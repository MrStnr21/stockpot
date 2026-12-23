// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

export type DigestGroup = 'repeat' | 'work' | 'expiring' | 'rest'

export interface DigestCandidate {
	readonly noteId: number
	readonly isRepeat: boolean
	readonly isPrivate: boolean
	readonly expiresAt: Date | null
	readonly firstShownAt: Date | null
	readonly createdAt: Date
}

export interface OrderedDigest {
	readonly selected: readonly DigestCandidate[]
	readonly carriedOver: readonly DigestCandidate[]
}

const groupRank: Readonly<Record<DigestGroup, number>> = {
	repeat: 0,
	work: 1,
	expiring: 2,
	rest: 3,
}

/** The start of local day `day + 3` in `timeZone`: a note leaving before it is about to leave. */
export function expiringBefore(day: string, timeZone: string): Date {
	const bound = Temporal.PlainDate.from(day).add({ days: 3 }).toZonedDateTime({ timeZone })

	return new Date(bound.epochMilliseconds)
}

export function groupOf(candidate: DigestCandidate, bound: Date): DigestGroup {
	if (candidate.isRepeat) {
		return 'repeat'
	}

	if (candidate.isPrivate) {
		return 'work'
	}

	if (candidate.expiresAt !== null && candidate.expiresAt < bound) {
		return 'expiring'
	}

	return 'rest'
}

/*
 * A shown unread note waits behind the notes never shown. Its group must not lift it over them: a
 * full digest of private or expiring notes would otherwise return unchanged until they are archived.
 * A repeat keeps its place, since the owner captured its term again.
 */
function isCarriedOver({ isRepeat, firstShownAt }: DigestCandidate): boolean {
	return !isRepeat && firstShownAt !== null
}

function compareDates(left: Date | null, right: Date | null): number {
	if (left === right) {
		return 0
	}

	if (left === null) {
		return -1
	}

	if (right === null) {
		return 1
	}

	return left.getTime() - right.getTime()
}

/** Orders new notes before carried-over ones, then by group and precedence, without mutating the input. */
export function orderDigest(
	candidates: readonly DigestCandidate[],
	options: { readonly limit: number; readonly expiringBefore: Date },
): OrderedDigest {
	const ordered = candidates
		.map((candidate) => ({ candidate, group: groupOf(candidate, options.expiringBefore) }))
		.toSorted((left, right) => {
			const { candidate: leftNote, group } = left
			const { candidate: rightNote } = right

			const carriedOver = Number(isCarriedOver(leftNote)) - Number(isCarriedOver(rightNote))

			if (carriedOver !== 0) {
				return carriedOver
			}

			if (group !== right.group) {
				return groupRank[group] - groupRank[right.group]
			}

			const expiry =
				group === 'expiring' ? compareDates(leftNote.expiresAt, rightNote.expiresAt) : 0

			return (
				expiry ||
				compareDates(leftNote.firstShownAt, rightNote.firstShownAt) ||
				leftNote.createdAt.getTime() - rightNote.createdAt.getTime() ||
				leftNote.noteId - rightNote.noteId
			)
		})
		.map(({ candidate }) => candidate)

	const limit = Math.max(0, options.limit)

	return { selected: ordered.slice(0, limit), carriedOver: ordered.slice(limit) }
}
