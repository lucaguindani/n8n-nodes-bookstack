import { INodeProperties } from 'n8n-workflow';
import { listOperations } from './ListOperations';

export const roleOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['role'],
			},
		},
		options: [
			{ name: 'Create', value: 'create', action: 'Create' },
			{ name: 'Delete', value: 'delete', action: 'Delete' },
			{ name: 'Get', value: 'get', action: 'Get' },
			{ name: 'Get Many', value: 'getAll', action: 'Get many' },
			{ name: 'Update', value: 'update', action: 'Update' },
		],
		default: 'getAll',
	},
];

export const roleFields: INodeProperties[] = [
	{
		displayName: 'Role ID',
		name: 'id',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['role'],
				operation: ['get', 'update', 'delete'],
			},
		},
		default: '',
		description: 'The unique identifier of the role',
		placeholder: 'Enter role ID (e.g., 26)',
	},

	// Fields for Create operation
	{
		displayName: 'Display Name',
		name: 'display_name',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['role'],
				operation: ['create'],
			},
		},
		default: '',
		description: 'Display name of the role (3 to 180 characters)',
		placeholder: 'Enter role name',
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		displayOptions: {
			show: {
				resource: ['role'],
				operation: ['create'],
			},
		},
		default: {},
		options: [
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				default: '',
				description: 'Description of the role (max 180 characters)',
			},
			{
				displayName: 'External Auth ID',
				name: 'external_auth_id',
				type: 'string',
				default: '',
				description:
					'ID used to match the role with groups of an external authentication system (max 180 characters)',
			},
			{
				displayName: 'MFA Enforced',
				name: 'mfa_enforced',
				type: 'boolean',
				default: false,
				description: 'Whether users with this role must use multi-factor authentication',
			},
			{
				displayName: 'Permissions',
				name: 'permissions',
				type: 'string',
				default: '',
				description: 'Comma-separated list of permission names to grant to the role',
				placeholder: 'book-view-all, book-update-all',
			},
		],
	},

	// Fields for Update operation
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		displayOptions: {
			show: {
				resource: ['role'],
				operation: ['update'],
			},
		},
		default: {},
		options: [
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				default: '',
				description: 'Description of the role (max 180 characters)',
			},
			{
				displayName: 'Display Name',
				name: 'display_name',
				type: 'string',
				default: '',
				description: 'Display name of the role (3 to 180 characters)',
				placeholder: 'Enter role name',
			},
			{
				displayName: 'External Auth ID',
				name: 'external_auth_id',
				type: 'string',
				default: '',
				description:
					'ID used to match the role with groups of an external authentication system (max 180 characters)',
			},
			{
				displayName: 'MFA Enforced',
				name: 'mfa_enforced',
				type: 'boolean',
				default: false,
				description: 'Whether users with this role must use multi-factor authentication',
			},
			{
				displayName: 'Permissions',
				name: 'permissions',
				type: 'string',
				default: '',
				description:
					'Comma-separated list of permission names. Replaces the permissions currently granted to the role; leave empty to clear them all.',
				placeholder: 'book-view-all, book-update-all',
			},
		],
	},
	...listOperations.map((op) => ({
		...op,
		displayOptions: {
			show: {
				...(op.displayOptions?.show ?? {}),
				resource: ['role'],
				operation: ['getAll'],
			},
		},
	})),
];
