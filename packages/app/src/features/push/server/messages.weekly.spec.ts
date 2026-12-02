// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { describe, expect, it } from 'bun:test'

import { t } from '#/lib/i18n'

import { weeklyMessage } from './messages'

const input = {
	day: '2026-11-22',
	added: 6,
	read: 4,
	archived: 2,
	top: { term: 'Kafka', times: 3, isPrivate: false },
}

describe('weeklyMessage', () => {
	it('combines both sentences and opens the counted week', () => {
		expect(weeklyMessage(input, 'en')).toEqual({
			title: 'Your week: 4 read, 6 added',
			body: 'Kafka came up 3 times. 2 notes went to the archive unread.',
			path: '/week?day=2026-11-22',
			tag: 'weekly',
			topic: 'weekly',
			ttl: 86_400,
			urgency: 'normal',
		})
	})

	it('shows only the sentences supported by the counts', () => {
		expect(weeklyMessage({ ...input, archived: 0 }, 'en').body).toBe('Kafka came up 3 times.')
		expect(weeklyMessage({ ...input, top: null, archived: 1 }, 'en').body).toBe(
			'1 note went to the archive unread.',
		)
		expect(weeklyMessage({ ...input, top: null, archived: 0 }, 'en').body).toBe('Open the summary')
	})

	it('keeps a private repeat out of the entire message', () => {
		const message = weeklyMessage({ ...input, top: { ...input.top, isPrivate: true } }, 'en')

		expect(message.body).toContain('a private note came up 3 times.')
		expect(JSON.stringify(message)).not.toContain(input.top.term)
	})

	it('cuts a 200-code-point term to 60 code points, including the ellipsis', () => {
		const term = '🧭'.repeat(200)
		const message = weeklyMessage({ ...input, top: { ...input.top, term } }, 'en')

		expect(message.body).toStartWith(`${'🧭'.repeat(59)}… came up 3 times.`)
	})

	it.each([
		[1, 'One'],
		[2, 'Few'],
		[5, 'Many'],
		[21, 'One'],
	] as const)('selects the Russian forms for %i', (count, suffix) => {
		const strings = t('ru').push

		const message = weeklyMessage(
			{ ...input, archived: count, top: { ...input.top, times: count } },
			'ru',
		)

		const top = strings[`weeklyTop${suffix}`]
			.replace('{term}', 'Kafka')
			.replace('{count}', String(count))

		const archived = strings[`weeklyArchived${suffix}`].replace('{count}', String(count))

		expect(message).toMatchObject({
			title: strings.weeklyTitle.replace('{read}', '4').replace('{added}', '6'),
			body: `${top} ${archived}`,
		})
	})
})
