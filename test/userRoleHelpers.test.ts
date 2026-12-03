import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
	assertRequiredFields,
	buildUserRoleBody,
	parseIdList,
	parseNameList,
	parseSingleId,
} from '../nodes/Bookstack/utils/userRoleHelpers';
import { getRequiredVersion } from '../nodes/Bookstack/utils/versionCompatibility';

describe('parseNameList', () => {
	it('splits a comma-separated string and trims the entries', () => {
		assert.deepEqual(parseNameList('book-view-all, book-update-all ,,'), [
			'book-view-all',
			'book-update-all',
		]);
	});

	it('accepts an array coming from an expression', () => {
		assert.deepEqual(parseNameList(['book-view-all', ' book-update-all ']), [
			'book-view-all',
			'book-update-all',
		]);
	});

	it('returns an empty list for empty input', () => {
		assert.deepEqual(parseNameList(''), []);
		assert.deepEqual(parseNameList(undefined), []);
	});
});

describe('parseIdList', () => {
	it('converts the entries to integers', () => {
		assert.deepEqual(parseIdList('1, 2,3', 'Roles'), [1, 2, 3]);
		assert.deepEqual(parseIdList([4, '5'], 'Roles'), [4, 5]);
		assert.deepEqual(parseIdList('', 'Roles'), []);
	});

	it('throws on a non-numeric entry instead of dropping it', () => {
		assert.throws(() => parseIdList('1, x2', 'Roles'), /Roles must be .* got "x2"/);
		assert.throws(() => parseIdList('1.5', 'Roles'), /got "1.5"/);
	});

	it('accepts the largest safe integer ID and rejects anything above it', () => {
		assert.deepEqual(parseIdList('9007199254740991', 'Roles'), [9007199254740991]);
		assert.throws(() => parseIdList('9007199254740992', 'Roles'), /got "9007199254740992"/);
		assert.throws(
			() => parseIdList('1, 99999999999999999999', 'Roles'),
			/got "99999999999999999999"/,
		);
	});
});

describe('parseSingleId', () => {
	it('returns the ID as a number', () => {
		assert.equal(parseSingleId('5', 'Migrate Ownership To'), 5);
		assert.equal(parseSingleId(' 12 ', 'Migrate Ownership To'), 12);
		assert.equal(parseSingleId(7, 'Migrate Ownership To'), 7);
	});

	it('accepts a single-entry array coming from an expression', () => {
		assert.equal(parseSingleId([5], 'Migrate Ownership To'), 5);
		assert.equal(parseSingleId(['7'], 'Migrate Ownership To'), 7);
	});

	it('accepts leading zeros and reads them as a plain number', () => {
		assert.equal(parseSingleId('00012', 'Migrate Ownership To'), 12);
		assert.equal(parseSingleId('0', 'Migrate Ownership To'), 0);
	});

	it('returns undefined for a blank value', () => {
		assert.equal(parseSingleId('', 'Migrate Ownership To'), undefined);
		assert.equal(parseSingleId('  ', 'Migrate Ownership To'), undefined);
		assert.equal(parseSingleId(undefined, 'Migrate Ownership To'), undefined);
	});

	it('rejects more than one ID', () => {
		assert.throws(
			() => parseSingleId('1,2', 'Migrate Ownership To'),
			/Migrate Ownership To accepts a single user ID/,
		);
	});

	it('rejects an array with more than one ID', () => {
		assert.throws(
			() => parseSingleId([5, 6], 'Migrate Ownership To'),
			/Migrate Ownership To accepts a single user ID/,
		);
	});

	it('accepts the largest safe integer ID and rejects anything above it', () => {
		assert.equal(parseSingleId('9007199254740991', 'Migrate Ownership To'), 9007199254740991);
		assert.throws(
			() => parseSingleId('9007199254740992', 'Migrate Ownership To'),
			/must be a numeric ID, got "9007199254740992"/,
		);
		assert.throws(
			() => parseSingleId('99999999999999999999', 'Migrate Ownership To'),
			/got "99999999999999999999"/,
		);
	});

	it('rejects negative, signed, hexadecimal and exponent values', () => {
		for (const value of ['-1', '+5', '0x10', '1e3', '٣']) {
			assert.throws(
				() => parseSingleId(value, 'Migrate Ownership To'),
				/must be a numeric ID/,
				`"${value}" should be rejected`,
			);
		}
		assert.throws(() => parseSingleId(-1, 'Migrate Ownership To'), /got "-1"/);
	});

	it('rejects a non-numeric value with a single-ID message', () => {
		assert.throws(
			() => parseSingleId('abc', 'Migrate Ownership To'),
			/Migrate Ownership To must be a numeric ID, got "abc"/,
		);
		assert.throws(() => parseSingleId('1.5', 'Migrate Ownership To'), /got "1.5"/);
	});
});

describe('buildUserRoleBody', () => {
	it('converts roles and permissions to arrays and keeps the other fields as provided', () => {
		assert.deepEqual(
			buildUserRoleBody('user', {
				name: 'Dan',
				email: 'dan@example.com',
				roles: '1,2',
				send_invite: true,
			}),
			{ name: 'Dan', email: 'dan@example.com', roles: [1, 2], send_invite: true },
		);
		assert.deepEqual(
			buildUserRoleBody('role', {
				display_name: 'Editors',
				permissions: 'book-view-all',
				mfa_enforced: false,
			}),
			{ display_name: 'Editors', permissions: ['book-view-all'], mfa_enforced: false },
		);
	});

	it('sends an empty list only when the field was set', () => {
		assert.deepEqual(buildUserRoleBody('user', { roles: '' }), { roles: [] });
		assert.deepEqual(buildUserRoleBody('role', { permissions: '' }), { permissions: [] });
		assert.deepEqual(buildUserRoleBody('user', {}), {});
		assert.deepEqual(buildUserRoleBody('role', {}), {});
	});

	it('leaves out a blank password but keeps one made of spaces', () => {
		assert.deepEqual(buildUserRoleBody('user', { name: 'Dan', password: '' }), { name: 'Dan' });
		assert.deepEqual(buildUserRoleBody('user', { password: 'correct-horse' }), {
			password: 'correct-horse',
		});
		assert.deepEqual(buildUserRoleBody('user', { password: '        ' }), { password: '        ' });
	});

	it('leaves out blank user name, email, external auth ID and language', () => {
		assert.deepEqual(
			buildUserRoleBody('user', { name: '', email: '  ', external_auth_id: '', language: ' ' }),
			{},
		);
		assert.deepEqual(
			buildUserRoleBody('user', { name: 'Dan', email: 'dan@example.com', language: 'fr' }),
			{ name: 'Dan', email: 'dan@example.com', language: 'fr' },
		);
	});

	it('leaves out a blank role display name but keeps a blank description and ext. ID', () => {
		assert.deepEqual(buildUserRoleBody('role', { display_name: '' }), {});
		assert.deepEqual(buildUserRoleBody('role', { display_name: '   ' }), {});
		assert.deepEqual(buildUserRoleBody('role', { description: '', external_auth_id: '' }), {
			description: '',
			external_auth_id: '',
		});
	});

	it('only applies the omit rules of the resource it is called for', () => {
		assert.deepEqual(buildUserRoleBody('role', { name: '' }), { name: '' });
		assert.deepEqual(buildUserRoleBody('user', { display_name: '' }), { display_name: '' });
	});

	it('does not touch values that are not strings', () => {
		assert.deepEqual(buildUserRoleBody('user', { send_invite: false }), { send_invite: false });
		assert.deepEqual(buildUserRoleBody('role', { mfa_enforced: false }), { mfa_enforced: false });
	});

	it('keeps a non-string value even in a field that is omitted when blank', () => {
		assert.deepEqual(buildUserRoleBody('user', { name: 0 }), { name: 0 });
		assert.deepEqual(buildUserRoleBody('role', { display_name: 0 }), { display_name: 0 });
	});
});

describe('assertRequiredFields', () => {
	it('accepts filled-in fields', () => {
		assert.doesNotThrow(() =>
			assertRequiredFields({ name: 'Dan', email: 'dan@example.com' }, ['name', 'email']),
		);
	});

	it('names the missing field in a readable way', () => {
		assert.throws(
			() => assertRequiredFields({ name: '', email: 'a@b.c' }, ['name', 'email']),
			/^Error: Name is required$/,
		);
		assert.throws(
			() => assertRequiredFields({ name: 'Dan', email: '' }, ['name', 'email']),
			/Email is required/,
		);
		assert.throws(
			() => assertRequiredFields({ display_name: '' }, ['display_name']),
			/Display Name is required/,
		);
	});

	it('does not treat a non-string value such as 0 as empty', () => {
		assert.doesNotThrow(() => assertRequiredFields({ name: 0 }, ['name']));
	});

	it('treats whitespace, null and a missing value as empty', () => {
		assert.throws(() => assertRequiredFields({ name: '   ' }, ['name']), /Name is required/);
		assert.throws(() => assertRequiredFields({ name: null }, ['name']), /Name is required/);
		assert.throws(() => assertRequiredFields({}, ['name']), /Name is required/);
	});
});

describe('user and role version requirements', () => {
	it('gates users at v22.02 and roles at v23.02', () => {
		assert.equal(getRequiredVersion('user', 'create'), 'v22.02');
		assert.equal(getRequiredVersion('role', 'getAll'), 'v23.02');
	});
});
