// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { faker } from '@faker-js/faker'
import { Factory } from 'fishery'

import type { TelegramCallback, TelegramMessage } from './schemas'

export const fakeToken = '123456:TEST-not-a-real-token-000000000000'

export const ownerId = 101

export const secondUserId = 102

export const messageFactory = Factory.define<TelegramMessage>(({ sequence }) => ({
	message_id: sequence,
	from: { id: ownerId, is_bot: false },
	chat: { id: ownerId, type: 'private' },
	text: faker.lorem.sentence(),
}))

export const updateFactory = Factory.define<{ update_id: number; message: TelegramMessage }>(
	({ sequence }) => ({
		update_id: sequence,
		message: messageFactory.build(),
	}),
)

export const callbackFactory = Factory.define<{
	update_id: number
	callback_query: TelegramCallback
}>(({ sequence }) => ({
	update_id: sequence,
	callback_query: {
		id: `callback-${sequence}`,
		from: { id: ownerId, is_bot: false },
		message: { date: 1234, message_id: 17, chat: { id: ownerId, type: 'private' } },
		data: 'c:5:7',
	},
}))
