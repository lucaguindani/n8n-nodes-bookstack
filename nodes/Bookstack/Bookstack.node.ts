import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	NodeOperationError,
	NodeApiError,
	NodeConnectionTypes,
	IDataObject,
	JsonObject,
} from 'n8n-workflow';

import { bookOperations, bookFields } from './descriptions/Book.description';
import { pageOperations, pageFields } from './descriptions/Page.description';
import { shelfOperations, shelfFields } from './descriptions/Shelf.description';
import { chapterOperations, chapterFields } from './descriptions/Chapter.description';
import { commentOperations, commentFields } from './descriptions/Comment.description';
import { globalOperations, globalFields } from './descriptions/Global.description';
import { imageOperations, imageFields } from './descriptions/Image.description';
import { attachmentOperations, attachmentFields } from './descriptions/Attachment.description';
import { roleOperations, roleFields } from './descriptions/Role.description';
import { userOperations, userFields } from './descriptions/User.description';
import { exportFields } from './descriptions/Export.description';
import { resourceProperty, versionCheckProperty } from './descriptions/ResourceProperty';
import {
	assertOperationsSupported,
	bookstackApiRequest,
	bookstackApiRequestBinary,
	bookstackApiRequestMultipart,
	validateRequiredParameters,
} from './utils/BookstackApiHelpers';
import {
	buildExportPath,
	getExportFileName,
	getExportMimeType,
	isExportFormat,
	isExportResource,
} from './utils/exportHelpers';
import { assertRequiredFields, buildUserRoleBody, parseSingleId } from './utils/userRoleHelpers';
import { IBookstackFilters } from './types/BookstackTypes';

type SearchItemMinimal = IDataObject;
type ContentResponseShape = IDataObject;

export class Bookstack implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'BookStack',
		name: 'bookstack',
		icon: 'file:../../icons/bookstack.svg',
		group: ['input'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Manage BookStack resources',
		defaults: { name: 'Bookstack' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [
			{
				name: 'bookstackApi',
				required: true,
			},
		],
		properties: [
			resourceProperty,
			...attachmentOperations,
			...attachmentFields,
			...bookOperations,
			...bookFields,
			...pageOperations,
			...pageFields,
			...shelfOperations,
			...shelfFields,
			...chapterOperations,
			...chapterFields,
			...commentOperations,
			...commentFields,
			...globalOperations,
			...globalFields,
			...imageOperations,
			...imageFields,
			...roleOperations,
			...roleFields,
			...userOperations,
			...userFields,
			...exportFields,
			versionCheckProperty,
		],
	};

	private readonly resourceEndpoints: Record<string, string> = {
		attachment: 'attachments',
		book: 'books',
		page: 'pages',
		shelf: 'shelves',
		chapter: 'chapters',
		comment: 'comments',
		image: 'image-gallery',
		role: 'roles',
		user: 'users',
	};

	private readonly userRoleRequiredFields: Record<string, string[]> = {
		role: ['display_name'],
		user: ['name', 'email'],
	};

	private readonly resourceFields: Record<string, string[]> = {
		book: ['name', 'description', 'tags', 'default_template_id'],
		page: ['name', 'html', 'markdown', 'book_id', 'chapter_id', 'tags'],
		chapter: ['name', 'description', 'book_id', 'tags'],
		shelf: ['name', 'description', 'books', 'tags'],
		comment: ['html', 'page_id', 'reply_to'],
	};

	private buildRequestBody(
		context: IExecuteFunctions,
		resource: string,
		itemIndex: number,
	): IDataObject {
		const body: IDataObject = {};
		const fields = this.resourceFields[resource];

		// Retrieve fields value and remove empty ones
		for (const field of fields) {
			const value = context.getNodeParameter(field, itemIndex, null);
			if (value !== null && value !== undefined && value !== '') {
				body[field] = value;
			}
		}

		// Convert tags string to array format, supporting "name" and "name:value" pairs
		if (body.tags && typeof body.tags === 'string') {
			body.tags = (body.tags as string)
				.split(',')
				.map((token) => token.trim())
				.filter((token) => token.length > 0)
				.map((token) => {
					const colonIndex = token.indexOf(':');
					if (colonIndex !== -1) {
						return {
							name: token.slice(0, colonIndex).trim(),
							value: token.slice(colonIndex + 1).trim(),
						};
					}
					return { name: token };
				});
		}

		// Convert books to array of integers
		if (body.books && typeof body.books === 'string') {
			body.books = body.books
				.split(',')
				.map((id: string) => parseInt(id.trim(), 10))
				.filter((id: number) => !isNaN(id));
		}

		// Convert strings into integers
		const intFields = ['page_id', 'reply_to', 'book_id', 'chapter_id', 'default_template_id'];
		for (const key of intFields) {
			const value = body[key];

			if (typeof value === 'string') {
				const parsed = parseInt(value.trim(), 10);

				if (!Number.isNaN(parsed)) {
					body[key] = parsed;
				}
			}
		}

		return body;
	}

	private validatePageCreation(
		body: IDataObject,
		context: IExecuteFunctions,
		itemIndex: number,
	): void {
		if (!body.book_id && !body.chapter_id) {
			throw new NodeOperationError(
				context.getNode(),
				'Either book_id or chapter_id must be provided when creating a page',
				{ itemIndex },
			);
		}

		if (!body.html && !body.markdown) {
			throw new NodeOperationError(
				context.getNode(),
				'Either html or markdown content must be provided when creating a page',
				{ itemIndex },
			);
		}
	}

	private buildBaseQueryParameters(context: IExecuteFunctions, itemIndex: number): IDataObject {
		const sortField = context.getNodeParameter('sortField', itemIndex, '') as string;
		const sortDirection = context.getNodeParameter('sortDirection', itemIndex, 'asc') as string;
		const filters = context.getNodeParameter('filters', itemIndex, {}) as IDataObject;

		const qs: IDataObject = {};

		if (sortField) {
			qs.sort = sortDirection === 'desc' ? `-${sortField}` : `+${sortField}`;
		}

		if (filters && (filters as IDataObject).filter) {
			const filterArray = Array.isArray((filters as IDataObject).filter)
				? ((filters as IDataObject).filter as IBookstackFilters[])
				: [(filters as IDataObject).filter as IBookstackFilters];
			filterArray.forEach((filter: IBookstackFilters) => {
				if (!filter?.field) return;
				const op = (filter.operation || 'eq').toString();
				const opPart = op !== 'eq' ? `:${op}` : '';
				(qs as IDataObject)[`filter[${filter.field}${opPart}]`] = filter.value;
			});
		}

		return qs;
	}

	private async handleSearchOperation(context: IExecuteFunctions, itemIndex: number) {
		let query = context.getNodeParameter('searchQuery', itemIndex) as string;
		const typeFilter = context.getNodeParameter('typeFilter', itemIndex) as string;
		const returnAll = context.getNodeParameter('returnAllSearch', itemIndex, false) as boolean;
		const limit = context.getNodeParameter('limit', itemIndex, 50) as number;
		const deepDive = context.getNodeParameter('deepDive', itemIndex, false) as boolean;

		validateRequiredParameters(context.getNode(), { query }, ['query']);

		if (typeFilter && typeFilter !== 'all') {
			query += ` {type:${typeFilter}}`;
		}

		const aggregated: SearchItemMinimal[] = [];
		let page = 1;
		const perPageMax = 100;

		try {
			while (true) {
				const perPage = returnAll
					? perPageMax
					: Math.min(perPageMax, Math.max(1, limit - aggregated.length));
				const qs = { query, count: perPage, page } as IDataObject;

				const searchResponse = await bookstackApiRequest.call(context, 'GET', '/search', {}, qs);
				const dataArray = (searchResponse as IDataObject).data as unknown;
				let resultsArray: IDataObject[] = [];
				if (Array.isArray(dataArray)) {
					resultsArray = dataArray as IDataObject[];
				} else if (Array.isArray(searchResponse as unknown as unknown[])) {
					resultsArray = searchResponse as unknown as IDataObject[];
				}

				const pageResults: SearchItemMinimal[] = resultsArray.map((item) => {
					return {
						id: (item as IDataObject).id ?? null,
						name: (item as IDataObject).name ?? null,
						type: (item as IDataObject).type ?? null,
						url: (item as IDataObject).url ?? null,
						created_at: (item as IDataObject).created_at ?? null,
						updated_at: (item as IDataObject).updated_at ?? null,
						preview: (item as IDataObject).preview_html ?? null,
						tags: (item as IDataObject).tags ?? null,
						book: (item as IDataObject).book ?? null,
						chapter: (item as IDataObject).chapter ?? null,
						fullContent: null,
					} as SearchItemMinimal;
				});

				aggregated.push(...pageResults);

				const noMore = pageResults.length < perPage || (!returnAll && aggregated.length >= limit);
				if (noMore) break;
				page += 1;
			}

			let structuredResults: SearchItemMinimal[] = aggregated;

			if (deepDive && Array.isArray(structuredResults)) {
				const enhancedResults: IDataObject[] = [];

				for (const item of structuredResults) {
					if (item.id && item.type) {
						try {
							const contentId = item.id as string | number;
							let contentEndpoint = '';

							switch (item.type as string) {
								case 'page':
									contentEndpoint = `/pages/${contentId}`;
									break;
								case 'chapter':
									contentEndpoint = `/chapters/${contentId}`;
									break;
								case 'book':
									contentEndpoint = `/books/${contentId}`;
									break;
								case 'bookshelf':
									contentEndpoint = `/shelves/${contentId}`;
									break;
							}

							const contentResponse = (await bookstackApiRequest.call(
								context,
								'GET',
								contentEndpoint,
								{},
								{},
							)) as ContentResponseShape;

							const fullContent: IDataObject = {};
							const setIfPresent = (key: string, alias?: string) => {
								const v = (contentResponse as IDataObject)[key];
								fullContent[alias || key] = v !== undefined ? v : null;
							};

							setIfPresent('created_by');
							setIfPresent('updated_by');

							if (item.type === 'page') {
								setIfPresent('priority');
								setIfPresent('revision_count');
								setIfPresent('draft');
								setIfPresent('html');
								setIfPresent('markdown');
							}

							if (item.type === 'chapter') {
								setIfPresent('priority');
								setIfPresent('description', 'description_html');
								setIfPresent('pages');
							}

							if (item.type === 'book') {
								setIfPresent('description', 'description_html');
								setIfPresent('contents');
								setIfPresent('cover');
							}

							if (item.type === 'bookshelf') {
								setIfPresent('description', 'description_html');
								setIfPresent('books');
								setIfPresent('cover');
							}

							enhancedResults.push({ ...(item as IDataObject), fullContent } as IDataObject);
						} catch {
							enhancedResults.push({
								...(item as IDataObject),
								fullContent: null,
								contentError: 'Failed to fetch full content for this item',
							} as IDataObject);
						}
					} else {
						enhancedResults.push(item as IDataObject);
					}
				}

				structuredResults = enhancedResults as IDataObject[];
			}

			// Apply limit if not returning all
			if (!returnAll && Array.isArray(structuredResults) && structuredResults.length > limit) {
				structuredResults = structuredResults.slice(0, limit);
			}

			return structuredResults as IDataObject[];
		} catch (error) {
			const e = error as Error;
			throw new NodeOperationError(context.getNode(), e.message || 'Unknown error', { itemIndex });
		}
	}

	private async handleAuditLogOperation(context: IExecuteFunctions, itemIndex: number) {
		const returnAll = context.getNodeParameter('returnAllAudit', itemIndex, false) as boolean;
		const limit = context.getNodeParameter('auditLimit', itemIndex, 50) as number;

		const perRequestMax = 500;
		let offset = 0;
		const aggregated: JsonObject[] = [];

		while (true) {
			const count = returnAll
				? perRequestMax
				: Math.min(perRequestMax, Math.max(1, limit - aggregated.length));
			const qs = { count, offset } as IDataObject;
			const res = await bookstackApiRequest.call(
				context,
				'GET',
				'/audit-log?sort=-created_at',
				{},
				qs,
			);
			const data: JsonObject[] = (res?.data ?? res) as JsonObject[];

			aggregated.push(...data);

			const noMore = data.length < count || (!returnAll && aggregated.length >= limit);
			if (noMore) break;
			offset += count;
		}

		return returnAll ? aggregated : aggregated.slice(0, limit);
	}

	private async handleGetAllOperation(
		context: IExecuteFunctions,
		endpoint: string,
		itemIndex: number,
	) {
		const returnAll = context.getNodeParameter('returnAll', itemIndex, false) as boolean;
		const limit = context.getNodeParameter('limit', itemIndex, 100) as number;

		const baseQs = this.buildBaseQueryParameters(context, itemIndex);
		const fullEndpoint = `/${endpoint}`;
		const perRequestMax = 500;
		let offset = 0;
		const aggregated: JsonObject[] = [];

		while (true) {
			const count = returnAll
				? perRequestMax
				: Math.min(perRequestMax, Math.max(1, limit - aggregated.length));
			const qs = { ...baseQs, count, offset } as IDataObject;
			const response = await bookstackApiRequest.call(context, 'GET', fullEndpoint, {}, qs);
			const data = (response as IDataObject).data ?? response;
			const pageItems: JsonObject[] = Array.isArray(data) ? (data as JsonObject[]) : [];
			aggregated.push(...pageItems);

			const noMore = pageItems.length < count || (!returnAll && aggregated.length >= limit);
			if (noMore) break;
			offset += count;
		}

		return returnAll ? aggregated : aggregated.slice(0, limit);
	}

	private async handleGetOperation(
		context: IExecuteFunctions,
		endpoint: string,
		itemIndex: number,
	) {
		const id = context.getNodeParameter('id', itemIndex) as string;
		return await bookstackApiRequest.call(context, 'GET', `/${endpoint}/${id}`, {}, {});
	}

	private async handleCreateOperation(
		context: IExecuteFunctions,
		resource: string,
		endpoint: string,
		itemIndex: number,
	) {
		const body = this.buildRequestBody(context, resource, itemIndex);

		if (resource === 'page') {
			this.validatePageCreation(body, context, itemIndex);
		}

		return await bookstackApiRequest.call(context, 'POST', `/${endpoint}`, body, {});
	}

	private async handleUpdateOperation(
		context: IExecuteFunctions,
		resource: string,
		endpoint: string,
		itemIndex: number,
	) {
		const id = context.getNodeParameter('id', itemIndex) as string;
		const body = this.buildRequestBody(context, resource, itemIndex);

		// Archived is only sent when added to Update Fields, so a text-only update keeps the current state
		if (resource === 'comment') {
			const updateFields = context.getNodeParameter('updateFields', itemIndex, {}) as IDataObject;
			if (typeof updateFields.archived === 'boolean') {
				body.archived = updateFields.archived;
			}
		}

		return await bookstackApiRequest.call(context, 'PUT', `/${endpoint}/${id}`, body, {});
	}

	private async handleDeleteOperation(
		context: IExecuteFunctions,
		endpoint: string,
		itemIndex: number,
	) {
		const id = context.getNodeParameter('id', itemIndex) as string;
		return await bookstackApiRequest.call(context, 'DELETE', `/${endpoint}/${id}`, {}, {});
	}

	private async handleExportOperation(
		context: IExecuteFunctions,
		resource: string,
		itemIndex: number,
	): Promise<INodeExecutionData> {
		const id = context.getNodeParameter('id', itemIndex) as string;
		const format = context.getNodeParameter('exportFormat', itemIndex) as string;
		const binaryProperty = context.getNodeParameter('exportBinaryProperty', itemIndex) as string;

		if (!isExportResource(resource) || !isExportFormat(format)) {
			throw new NodeOperationError(
				context.getNode(),
				`Export is not supported for "${resource}" in format "${format}"`,
				{ itemIndex },
			);
		}

		const { data, headers } = await bookstackApiRequestBinary.call(
			context,
			buildExportPath(resource, id, format),
		);
		const fileName = getExportFileName(headers['content-disposition'], resource, id, format);
		const mimeType = getExportMimeType(headers['content-type'], format);
		const binaryData = await context.helpers.prepareBinaryData(data, fileName, mimeType);

		return {
			json: { id, resource, format, fileName, mimeType, size: data.length },
			binary: { [binaryProperty]: binaryData },
			pairedItem: { item: itemIndex },
		};
	}

	private async handleCreateAttachmentOperation(context: IExecuteFunctions, itemIndex: number) {
		const name = context.getNodeParameter('name', itemIndex) as string;
		const uploadedTo = context.getNodeParameter('uploaded_to', itemIndex) as string;
		const attachmentType = context.getNodeParameter('attachmentType', itemIndex, 'file') as string;

		if (attachmentType === 'file') {
			const binaryPropertyName = context.getNodeParameter(
				'binaryPropertyName',
				itemIndex,
			) as string;
			const formFields: Record<string, string> = {
				name,
				uploaded_to: uploadedTo,
			};
			return await bookstackApiRequestMultipart.call(
				context,
				'POST',
				'/attachments',
				formFields,
				binaryPropertyName,
				itemIndex,
				'file',
			);
		} else {
			const link = context.getNodeParameter('link', itemIndex) as string;
			return await bookstackApiRequest.call(
				context,
				'POST',
				'/attachments',
				{ name, uploaded_to: uploadedTo, link },
				{},
			);
		}
	}

	private async handleUpdateAttachmentOperation(context: IExecuteFunctions, itemIndex: number) {
		const id = context.getNodeParameter('id', itemIndex) as string;
		const attachmentType = context.getNodeParameter('attachmentType', itemIndex, 'file') as string;

		if (attachmentType === 'file') {
			const binaryPropertyName = context.getNodeParameter(
				'binaryPropertyName',
				itemIndex,
				'',
			) as string;
			const name = context.getNodeParameter('name', itemIndex, '') as string;
			const uploadedTo = context.getNodeParameter('uploaded_to', itemIndex, '') as string;

			const formFields: Record<string, string> = {};
			if (name) formFields['name'] = name;
			if (uploadedTo) formFields['uploaded_to'] = uploadedTo;

			return await bookstackApiRequestMultipart.call(
				context,
				'PUT',
				`/attachments/${id}`,
				formFields,
				binaryPropertyName || undefined,
				itemIndex,
				'file',
			);
		} else {
			const name = context.getNodeParameter('name', itemIndex, '') as string;
			const uploadedTo = context.getNodeParameter('uploaded_to', itemIndex, '') as string;
			const link = context.getNodeParameter('link', itemIndex, '') as string;

			const body: IDataObject = {};
			if (name) body.name = name;
			if (uploadedTo) body.uploaded_to = uploadedTo;
			if (link) body.link = link;

			return await bookstackApiRequest.call(context, 'PUT', `/attachments/${id}`, body, {});
		}
	}

	private async handleCreateImageOperation(context: IExecuteFunctions, itemIndex: number) {
		const uploadedTo = context.getNodeParameter('uploaded_to', itemIndex) as string;
		const name = context.getNodeParameter('name', itemIndex, '') as string;
		const binaryPropertyName = context.getNodeParameter('binaryPropertyName', itemIndex) as string;

		const formFields: Record<string, string> = {
			type: 'gallery',
			uploaded_to: uploadedTo,
		};
		if (name) formFields['name'] = name;

		return await bookstackApiRequestMultipart.call(
			context,
			'POST',
			'/image-gallery',
			formFields,
			binaryPropertyName,
			itemIndex,
		);
	}

	private async handleUpdateImageOperation(context: IExecuteFunctions, itemIndex: number) {
		const id = context.getNodeParameter('id', itemIndex) as string;
		const name = context.getNodeParameter('name', itemIndex, '') as string;
		const binaryPropertyName = context.getNodeParameter('binaryPropertyName', itemIndex) as string;

		const formFields: Record<string, string> = {};
		if (name) formFields['name'] = name;

		return await bookstackApiRequestMultipart.call(
			context,
			'PUT',
			`/image-gallery/${id}`,
			formFields,
			binaryPropertyName,
			itemIndex,
		);
	}

	private async handleCreateUserRoleOperation(
		context: IExecuteFunctions,
		resource: string,
		endpoint: string,
		itemIndex: number,
	) {
		const fields: IDataObject = {};
		for (const field of this.userRoleRequiredFields[resource]) {
			fields[field] = context.getNodeParameter(field, itemIndex);
		}
		assertRequiredFields(fields, this.userRoleRequiredFields[resource]);
		const additionalFields = context.getNodeParameter(
			'additionalFields',
			itemIndex,
			{},
		) as IDataObject;
		const body = buildUserRoleBody(resource as 'user' | 'role', {
			...fields,
			...additionalFields,
		});

		return await bookstackApiRequest.call(context, 'POST', `/${endpoint}`, body, {});
	}

	private async handleUpdateUserRoleOperation(
		context: IExecuteFunctions,
		resource: string,
		endpoint: string,
		itemIndex: number,
	) {
		const id = context.getNodeParameter('id', itemIndex) as string;
		const updateFields = context.getNodeParameter('updateFields', itemIndex, {}) as IDataObject;
		const body = buildUserRoleBody(resource as 'user' | 'role', updateFields);

		return await bookstackApiRequest.call(context, 'PUT', `/${endpoint}/${id}`, body, {});
	}

	private async handleDeleteUserOperation(context: IExecuteFunctions, itemIndex: number) {
		const id = context.getNodeParameter('id', itemIndex) as string;
		const migrateTo = context.getNodeParameter('migrate_ownership_id', itemIndex, '') as string;

		const body: IDataObject = {};
		const migrateOwnershipId = parseSingleId(migrateTo, 'Migrate Ownership To');
		if (migrateOwnershipId !== undefined) {
			body.migrate_ownership_id = migrateOwnershipId;
		}

		return await bookstackApiRequest.call(context, 'DELETE', `/users/${id}`, body, {});
	}

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const nodeInstance = new Bookstack();

		// Fail before any request is sent if the instance is too old for a requested operation
		const requested = new Map<string, { resource: string; operation: string; variant?: string }>();
		for (let i = 0; i < items.length; i++) {
			const skip = this.getNodeParameter('options.skipVersionCheck', i, false) as boolean;
			if (skip) continue;

			const resource = this.getNodeParameter('resource', i) as string;
			const operation = this.getNodeParameter('operation', i) as string;
			const variant =
				operation === 'export'
					? (this.getNodeParameter('exportFormat', i, 'html') as string)
					: undefined;
			requested.set(`${resource}.${operation}.${variant ?? ''}`, { resource, operation, variant });
		}
		await assertOperationsSupported.call(this, [...requested.values()]);

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				let responseData: IDataObject[] | IDataObject | undefined;

				if (resource === 'attachment') {
					const endpoint = nodeInstance.resourceEndpoints['attachment'];

					switch (operation) {
						case 'getAll':
							responseData = (await nodeInstance.handleGetAllOperation(
								this,
								endpoint,
								i,
							)) as IDataObject[];
							break;
						case 'get': {
							const raw = (await nodeInstance.handleGetOperation(this, endpoint, i)) as IDataObject;
							const includeContent = this.getNodeParameter('includeContent', i, false) as boolean;
							if (!includeContent) {
								delete raw.content;
							}
							responseData = raw;
							break;
						}
						case 'create':
							responseData = (await nodeInstance.handleCreateAttachmentOperation(
								this,
								i,
							)) as IDataObject;
							break;
						case 'update':
							responseData = (await nodeInstance.handleUpdateAttachmentOperation(
								this,
								i,
							)) as IDataObject;
							break;
						case 'delete':
							responseData = (await nodeInstance.handleDeleteOperation(
								this,
								endpoint,
								i,
							)) as IDataObject;
							break;
					}
				} else if (resource === 'global') {
					if (operation === 'search') {
						responseData = (await nodeInstance.handleSearchOperation(this, i)) as IDataObject[];
					} else if (operation === 'auditLogList') {
						responseData = (await nodeInstance.handleAuditLogOperation(this, i)) as IDataObject[];
					} else if (operation === 'systemInfo') {
						responseData = (await bookstackApiRequest.call(this, 'GET', '/system')) as IDataObject;
					}
				} else if (['book', 'page', 'shelf', 'chapter', 'comment'].includes(resource)) {
					const endpoint = nodeInstance.resourceEndpoints[resource];

					switch (operation) {
						case 'getAll':
							responseData = (await nodeInstance.handleGetAllOperation(
								this,
								endpoint,
								i,
							)) as IDataObject[];
							break;
						case 'get':
							responseData = (await nodeInstance.handleGetOperation(
								this,
								endpoint,
								i,
							)) as IDataObject;
							break;
						case 'create':
							responseData = (await nodeInstance.handleCreateOperation(
								this,
								resource,
								endpoint,
								i,
							)) as IDataObject;
							break;
						case 'update':
							responseData = (await nodeInstance.handleUpdateOperation(
								this,
								resource,
								endpoint,
								i,
							)) as IDataObject;
							break;
						case 'delete':
							responseData = (await nodeInstance.handleDeleteOperation(
								this,
								endpoint,
								i,
							)) as IDataObject;
							break;
						case 'export':
							returnData.push(await nodeInstance.handleExportOperation(this, resource, i));
							continue;
					}
				} else if (resource === 'user' || resource === 'role') {
					const endpoint = nodeInstance.resourceEndpoints[resource];

					switch (operation) {
						case 'getAll':
							responseData = (await nodeInstance.handleGetAllOperation(
								this,
								endpoint,
								i,
							)) as IDataObject[];
							break;
						case 'get':
							responseData = (await nodeInstance.handleGetOperation(
								this,
								endpoint,
								i,
							)) as IDataObject;
							break;
						case 'create':
							responseData = (await nodeInstance.handleCreateUserRoleOperation(
								this,
								resource,
								endpoint,
								i,
							)) as IDataObject;
							break;
						case 'update':
							responseData = (await nodeInstance.handleUpdateUserRoleOperation(
								this,
								resource,
								endpoint,
								i,
							)) as IDataObject;
							break;
						case 'delete':
							responseData =
								resource === 'user'
									? ((await nodeInstance.handleDeleteUserOperation(this, i)) as IDataObject)
									: ((await nodeInstance.handleDeleteOperation(this, endpoint, i)) as IDataObject);
							break;
					}
				} else if (resource === 'image') {
					const endpoint = nodeInstance.resourceEndpoints['image'];

					switch (operation) {
						case 'getAll':
							responseData = (await nodeInstance.handleGetAllOperation(
								this,
								endpoint,
								i,
							)) as IDataObject[];
							break;
						case 'get':
							responseData = (await nodeInstance.handleGetOperation(
								this,
								endpoint,
								i,
							)) as IDataObject;
							break;
						case 'create':
							responseData = (await nodeInstance.handleCreateImageOperation(
								this,
								i,
							)) as IDataObject;
							break;
						case 'update':
							responseData = (await nodeInstance.handleUpdateImageOperation(
								this,
								i,
							)) as IDataObject;
							break;
						case 'delete':
							responseData = (await nodeInstance.handleDeleteOperation(
								this,
								endpoint,
								i,
							)) as IDataObject;
							break;
					}
				}

				if (Array.isArray(responseData)) {
					responseData.forEach((item: IDataObject) => {
						returnData.push({
							json: item,
							pairedItem: { item: i },
						});
					});
				} else if (responseData !== undefined) {
					returnData.push({
						json: responseData as IDataObject,
						pairedItem: { item: i },
					});
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message ?? 'Unknown error' },
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeOperationError) {
					throw new NodeOperationError(this.getNode(), error.message, { itemIndex: i });
				}
				const e = error as Error;
				if (e?.constructor?.name === 'NodeApiError') {
					throw new NodeApiError(this.getNode(), error as JsonObject);
				}
				throw new NodeOperationError(this.getNode(), e.message || 'Unknown error', {
					itemIndex: i,
				});
			}
		}

		return [returnData];
	}
}
