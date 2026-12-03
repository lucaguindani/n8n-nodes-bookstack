import { INodeProperties } from 'n8n-workflow';
import { listOperations } from './ListOperations';

export const userOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['user'],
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

export const userFields: INodeProperties[] = [
	{
		displayName: 'User ID',
		name: 'id',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['user'],
				operation: ['get', 'update', 'delete'],
			},
		},
		default: '',
		description: 'The unique identifier of the user',
		placeholder: 'Enter user ID (e.g., 11)',
	},

	// Fields for Create operation
	{
		displayName: 'Name',
		name: 'name',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['user'],
				operation: ['create'],
			},
		},
		default: '',
		description: 'Name of the user (max 100 characters)',
		placeholder: 'Enter user name',
	},
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		required: true,
		displayOptions: {
			show: {
				resource: ['user'],
				operation: ['create'],
			},
		},
		default: '',
		description: 'Email address of the user (must be unique)',
		placeholder: 'name@email.com',
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		displayOptions: {
			show: {
				resource: ['user'],
				operation: ['create'],
			},
		},
		default: {},
		options: [
			{
				displayName: 'External Auth ID',
				name: 'external_auth_id',
				type: 'string',
				default: '',
				description: 'ID used to match the user with an external authentication system',
			},
			{
				displayName: 'Language',
				name: 'language',
				type: 'string',
				default: '',
				description: 'Language code for the user interface (max 15 characters)',
				placeholder: 'en',
			},
			{
				displayName: 'Password',
				name: 'password',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				description: 'Password of the user (min 8 characters). A blank value is ignored.',
			},
			{
				displayName: 'Roles',
				name: 'roles',
				type: 'string',
				default: '',
				description: 'Comma-separated list of role IDs to assign to the user',
				placeholder: '1,2,3',
			},
			{
				displayName: 'Send Invite',
				name: 'send_invite',
				type: 'boolean',
				default: false,
				description: 'Whether to send an invitation email so the user can set their own password',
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
				resource: ['user'],
				operation: ['update'],
			},
		},
		default: {},
		options: [
			{
				displayName: 'Email',
				name: 'email',
				type: 'string',
				default: '',
				description: 'Email address of the user (must be unique)',
				placeholder: 'name@email.com',
			},
			{
				displayName: 'External Auth ID',
				name: 'external_auth_id',
				type: 'string',
				default: '',
				description: 'ID used to match the user with an external authentication system',
			},
			{
				displayName: 'Language',
				name: 'language',
				type: 'string',
				default: '',
				description: 'Language code for the user interface (max 15 characters)',
				placeholder: 'en',
			},
			{
				displayName: 'Name',
				name: 'name',
				type: 'string',
				default: '',
				description: 'Name of the user (max 100 characters)',
				placeholder: 'Enter user name',
			},
			{
				displayName: 'Password',
				name: 'password',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				description: 'Password of the user (min 8 characters). A blank value is ignored.',
			},
			{
				displayName: 'Roles',
				name: 'roles',
				type: 'string',
				default: '',
				description:
					'Comma-separated list of role IDs. Replaces the roles currently assigned to the user; leave empty to remove them all.',
				placeholder: '1,2,3',
			},
		],
	},

	// Fields for Delete operation
	{
		displayName: 'Migrate Ownership To',
		name: 'migrate_ownership_id',
		type: 'string',
		displayOptions: {
			show: {
				resource: ['user'],
				operation: ['delete'],
			},
		},
		default: '',
		description:
			'ID of the user who becomes the owner of the content owned by the deleted user (leave empty to skip)',
		placeholder: 'Enter user ID (e.g., 5)',
	},
	...listOperations.map((op) => ({
		...op,
		displayOptions: {
			show: {
				...(op.displayOptions?.show ?? {}),
				resource: ['user'],
				operation: ['getAll'],
			},
		},
	})),
];
