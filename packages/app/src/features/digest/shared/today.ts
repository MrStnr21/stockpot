// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import * as v from 'valibot'

export const todayActions = ['understood', 'deeper', 'kept', 'dismissed'] as const

export type TodayAction = (typeof todayActions)[number]

export const todayActionSchema = v.picklist(todayActions)

const naturalNumber = v.pipe(v.number(), v.safeInteger(), v.minValue(0))

const positiveInteger = v.pipe(naturalNumber, v.minValue(1))

const day = v.pipe(v.string(), v.isoDate())

const timestamp = v.pipe(v.string(), v.isoTimestamp())

/** The level written so far; `null` for a card that has only one. */
const repeatLevel = v.nullable(v.picklist([1, 2, 3]))

const reasonSchema = v.variant('kind', [
	v.object({ kind: v.literal('repeat'), level: repeatLevel }),
	v.object({ kind: v.literal('leaves'), at: timestamp }),
	v.object({ kind: v.literal('researchNow') }),
])

const categorySchema = v.object({ name: v.string(), color: v.string(), icon: v.string() })

const blockSchema = v.object({
	heading: v.string(),
	text: v.string(),
	example: v.nullable(v.string()),
})

const cardSchema = v.object({
	noteId: positiveInteger,
	title: v.string(),
	isPrivate: v.boolean(),
	category: v.nullable(categorySchema),
	flag: v.nullable(v.picklist(['draft', 'unsure'])),
	minutes: v.pipe(v.number(), v.minValue(1)),
	sense: v.nullable(v.string()),
	block: v.nullable(blockSchema),
	/** Whether the owner can ask for another level: a word's card only. */
	canGoDeeper: v.boolean(),
	reason: v.nullable(reasonSchema),
})

export const todayItemSchema = v.object({
	position: naturalNumber,
	card: cardSchema,
	action: v.nullable(todayActionSchema),
	actedBy: v.nullable(v.picklist(['today', 'elsewhere'])),
	deeperLevel: v.nullable(v.picklist([2, 3])),
})

export const todayItemResponseSchema = v.object({ item: todayItemSchema })

const digestSchema = v.object({ id: positiveInteger, day, isOpened: v.boolean() })

const termsSchema = v.pipe(v.array(v.string()), v.maxLength(6), v.readonly())

export const todayViewSchema = v.object({
	digest: v.nullable(digestSchema),
	items: v.pipe(v.array(todayItemSchema), v.readonly()),
	tomorrow: v.pipe(v.object({ count: naturalNumber, terms: termsSchema }), v.readonly()),
	timeZone: v.string(),
	digestTime: v.string(),
	limit: positiveInteger,
})

export type TodayReason = Readonly<v.InferOutput<typeof reasonSchema>>

export type TodayCard = Readonly<v.InferOutput<typeof cardSchema>>

export type TodayItem = Readonly<v.InferOutput<typeof todayItemSchema>>

export type TodayView = Readonly<v.InferOutput<typeof todayViewSchema>>
