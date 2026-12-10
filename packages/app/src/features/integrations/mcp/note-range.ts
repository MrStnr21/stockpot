// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

interface Days {
	readonly day?: string
	readonly from?: string
	readonly to?: string
}

function parseCalendarDate(value: string): Temporal.PlainDate | undefined {
	try {
		return Temporal.PlainDate.from(value)
	} catch {
		return undefined
	}
}

function localDate(now: Date, timeZone: string): Temporal.PlainDate {
	return Temporal.Instant.fromEpochMilliseconds(now.getTime())
		.toZonedDateTimeISO(timeZone)
		.toPlainDate()
}

function daysOf(
	{ day, from, to }: Days,
	now: () => Date,
	timeZone: string,
): { from: Temporal.PlainDate; to: Temporal.PlainDate } | { issues: string[] } | null {
	if (day !== undefined) {
		if (from !== undefined || to !== undefined) {
			return { issues: ['day: Use day or a from/to range.'] }
		}

		const date =
			day === 'today' || day === 'yesterday'
				? localDate(now(), timeZone).subtract({ days: day === 'today' ? 0 : 1 })
				: parseCalendarDate(day)

		return date === undefined
			? { issues: ['day: Use a valid calendar date.'] }
			: { from: date, to: date }
	}

	if (from === undefined && to === undefined) {
		return null
	}

	if (from === undefined || to === undefined) {
		return { issues: [from === undefined ? 'from: Required with to.' : 'to: Required with from.'] }
	}

	const start = parseCalendarDate(from)
	const end = parseCalendarDate(to)

	if (start === undefined || end === undefined) {
		const issues = [
			...(start === undefined ? ['from: Use a valid calendar date.'] : []),
			...(end === undefined ? ['to: Use a valid calendar date.'] : []),
		]

		return { issues }
	}

	const { days } = start.until(end)

	return days >= 0 && days < 31
		? { from: start, to: end }
		: { issues: ['to: Use an inclusive range of 1 to 31 days.'] }
}

export function noteRange(
	input: Days,
	now: () => Date,
	timeZone: string,
): { from: Date; before: Date } | { issues: string[] } | null {
	const days = daysOf(input, now, timeZone)

	if (days === null || 'issues' in days) {
		return days
	}

	return {
		from: new Date(days.from.toZonedDateTime(timeZone).epochMilliseconds),
		before: new Date(days.to.add({ days: 1 }).toZonedDateTime(timeZone).epochMilliseconds),
	}
}
