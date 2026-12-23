// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { expiringBefore, groupOf, orderDigest, type DigestCandidate } from './order'

const bound = new Date('2026-11-24T00:00:00Z')

const earlier = new Date('2026-11-20T00:00:00Z')

const later = new Date('2026-11-21T00:00:00Z')

const expiresSoon = new Date('2026-11-23T00:00:00Z')

const options = { limit: 5, expiringBefore: bound }

function candidate(noteId: number, overrides: Partial<DigestCandidate> = {}): DigestCandidate {
	return {
		noteId,
		isRepeat: false,
		isPrivate: false,
		expiresAt: null,
		firstShownAt: null,
		createdAt: earlier,
		...overrides,
	}
}

describe('orderDigest', () => {
	it('ranks repeats, work, expiring and rest ahead of creation order', () => {
		const candidates = [
			candidate(1, { createdAt: new Date('2026-11-17T00:00:00Z') }),
			candidate(2, { createdAt: new Date('2026-11-18T00:00:00Z'), expiresAt: expiresSoon }),
			candidate(3, { createdAt: new Date('2026-11-19T00:00:00Z'), isPrivate: true }),
			candidate(4, { isRepeat: true }),
		]

		const { selected } = orderDigest(candidates, options)

		expect(selected.map(({ noteId }) => noteId)).toEqual([4, 3, 2, 1])
	})

	it.each([
		[{ isRepeat: true, isPrivate: true, expiresAt: expiresSoon }, 'repeat'],
		[{ isPrivate: true, expiresAt: expiresSoon }, 'work'],
		[{ expiresAt: expiresSoon }, 'expiring'],
	] as const)('uses the first matching group for %o', (overrides, group) => {
		expect(groupOf(candidate(1, overrides), bound)).toBe(group)
	})

	it.each([
		['one millisecond before the bound', new Date(bound.getTime() - 1), 'expiring'],
		['exactly at the bound', bound, 'rest'],
		['in the past', earlier, 'expiring'],
		['without a deadline', null, 'rest'],
	] as const)('groups a deadline %s', (_label, expiresAt, group) => {
		expect(groupOf(candidate(1, { expiresAt }), bound)).toBe(group)
	})

	it('puts notes never shown before carried-over ones of any group, but not before a repeat', () => {
		const shown = { firstShownAt: earlier }
		const rest = candidate(1)
		const carriedWork = candidate(2, { ...shown, isPrivate: true })
		const carriedExpiring = candidate(3, { ...shown, expiresAt: expiresSoon })
		const carriedRepeat = candidate(4, { ...shown, isRepeat: true })

		expect(
			orderDigest([carriedExpiring, carriedWork, rest, carriedRepeat], options).selected,
		).toEqual([carriedRepeat, rest, carriedWork, carriedExpiring])
	})

	it('puts the earlier deadline first even when that note was created later', () => {
		const expiresLater = candidate(1, { expiresAt: expiresSoon })
		const expiresEarlier = candidate(2, { expiresAt: later, createdAt: later })

		expect(orderDigest([expiresLater, expiresEarlier], options).selected).toEqual([
			expiresEarlier,
			expiresLater,
		])
	})

	it.each([
		['never shown before shown', { createdAt: later }, { firstShownAt: earlier }],
		[
			'earlier showing before later showing',
			{ firstShownAt: earlier, createdAt: later },
			{ firstShownAt: later },
		],
		[
			'earlier creation with the same showing time',
			{ firstShownAt: later },
			{ firstShownAt: later, createdAt: later },
		],
	] as const)('puts %s within a group, ahead of id', (_label, preferred, other) => {
		const first = candidate(2, preferred)
		const second = candidate(1, other)

		expect(orderDigest([second, first], options).selected).toEqual([first, second])
	})

	it('uses the lower id when creation and showing time tie', () => {
		const first = candidate(1)
		const second = candidate(2)

		expect(orderDigest([second, first], options).selected).toEqual([first, second])
	})

	it.each([
		[3, [1, 2, 3], [4, 5]],
		[6, [1, 2, 3, 4, 5], []],
		[0, [], [1, 2, 3, 4, 5]],
		[-1, [], [1, 2, 3, 4, 5]],
	] satisfies [number, number[], number[]][])(
		'splits the ordered list at limit %i',
		(limit, selectedIds, carriedOverIds) => {
			const candidates = [5, 4, 3, 2, 1].map((id) => candidate(id))

			const { selected, carriedOver } = orderDigest(candidates, { ...options, limit })

			expect({
				selected: selected.map(({ noteId }) => noteId),
				carriedOver: carriedOver.map(({ noteId }) => noteId),
			}).toEqual({ selected: selectedIds, carriedOver: carriedOverIds })
		},
	)

	it('returns empty lists without candidates', () => {
		expect(orderDigest([], options)).toEqual({ selected: [], carriedOver: [] })
	})

	it('leaves the input in its original order', () => {
		const candidates = Object.freeze([candidate(2), candidate(1)])

		orderDigest(candidates, options)

		expect(candidates.map(({ noteId }) => noteId)).toEqual([2, 1])
	})

	describe('expiringBefore', () => {
		it.each([
			['2026-11-21', 'UTC', '2026-11-24T00:00:00Z'],
			['2026-11-21', 'Asia/Tokyo', '2026-11-23T15:00:00Z'],
			['2026-10-23', 'Europe/Berlin', '2026-10-25T23:00:00Z'],
			['2026-03-27', 'Europe/Berlin', '2026-03-29T22:00:00Z'],
		])('finds the start of the third following day from %s in %s', (day, timeZone, expected) => {
			expect(expiringBefore(day, timeZone)).toEqual(new Date(expected))
		})
	})
})
