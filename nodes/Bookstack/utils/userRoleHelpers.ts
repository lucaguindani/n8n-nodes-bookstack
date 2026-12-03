import type { IDataObject } from 'n8n-workflow';

/**
 * Split a comma-separated string (or an array coming from an expression) into trimmed, non-empty tokens
 */
export function parseNameList(value: unknown): string[] {
	const raw: unknown[] = Array.isArray(value) ? value : String(value ?? '').split(',');
	return raw.map((token) => String(token).trim()).filter((token) => token.length > 0);
}

/**
 * Read a token as an ID: digits only, and a safe integer (at most 9007199254740991, i.e.
 * Number.MAX_SAFE_INTEGER). Above that, different digit strings map to the same JavaScript number,
 * so a different ID than the one entered could be sent; such a token is rejected (undefined).
 * This is a value limit, not a digit count: some 16-digit IDs pass and others do not.
 */
function toSafeId(token: string): number | undefined {
	if (!/^\d+$/.test(token)) return undefined;
	const id = Number(token);
	return Number.isSafeInteger(id) ? id : undefined;
}

/**
 * Same as parseNameList but for numeric IDs. Throws on an invalid entry instead of dropping it,
 * since the list replaces the existing one on the BookStack side.
 */
export function parseIdList(value: unknown, label: string): number[] {
	return parseNameList(value).map((token) => {
		const id = toSafeId(token);
		if (id === undefined) {
			throw new Error(`${label} must be a comma-separated list of numeric IDs, got "${token}"`);
		}
		return id;
	});
}

/**
 * Parse a field that holds one numeric ID. A blank value gives undefined; a list or a
 * non-numeric value throws, since the ID is sent as is and a wrong one must not be dropped.
 */
export function parseSingleId(value: unknown, label: string): number | undefined {
	const tokens = parseNameList(value);
	if (tokens.length === 0) return undefined;
	if (tokens.length > 1) {
		throw new Error(`${label} accepts a single user ID`);
	}
	const id = toSafeId(tokens[0]);
	if (id === undefined) {
		throw new Error(`${label} must be a numeric ID, got "${tokens[0]}"`);
	}
	return id;
}

const REQUIRED_FIELD_LABELS: Record<string, string> = {
	name: 'Name',
	email: 'Email',
	display_name: 'Display Name',
};

/**
 * Fail with a readable message when a required field is empty, so the request is never sent.
 * Needed because n8n only checks `required` on the typed value, not on what an expression resolves to.
 */
export function assertRequiredFields(fields: IDataObject, required: string[]): void {
	for (const key of required) {
		const value = fields[key];
		if (value === undefined || value === null || String(value).trim() === '') {
			throw new Error(`${REQUIRED_FIELD_LABELS[key] ?? key} is required`);
		}
	}
}

/**
 * Fields that are left out of the request when blank, because sending "" either wipes the value
 * (role display name) or is ignored by BookStack. Description and external auth ID of a role are
 * not listed: a blank value there clears them on purpose.
 */
const OMIT_WHEN_BLANK: Record<'user' | 'role', string[]> = {
	user: ['name', 'email', 'external_auth_id', 'language', 'password'],
	role: ['display_name'],
};

/**
 * Build the request body of a user or role from the fields set in the node.
 * Blank values of the OMIT_WHEN_BLANK fields are left out (a blank password only when empty, since
 * spaces can be a deliberate password). Everything else is sent as provided, so an empty
 * roles/permissions list clears the existing one.
 */
export function buildUserRoleBody(resource: 'user' | 'role', fields: IDataObject): IDataObject {
	const body: IDataObject = {};

	for (const [key, value] of Object.entries(fields)) {
		if (value === undefined || value === null) continue;
		if (OMIT_WHEN_BLANK[resource].includes(key) && typeof value === 'string') {
			const blank = key === 'password' ? value === '' : value.trim() === '';
			if (blank) continue;
		}

		if (key === 'roles') {
			body.roles = parseIdList(value, 'Roles');
		} else if (key === 'permissions') {
			body.permissions = parseNameList(value);
		} else {
			body[key] = value;
		}
	}

	return body;
}
