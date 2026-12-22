// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { SettingsMessages } from './settings-en'

/** The integrations page's strings, in Russian: mounted as `integrations` in `settings-ru.ts`. */
export const integrationsRu: SettingsMessages['integrations'] = {
	title: 'Интеграции',
	intro: 'Все необязательны. Каждая выключена, пока вы её не настроите.',
	none: 'Пока нет',
	notAvailable: 'Пока недоступно',
	howToSetUp: 'Как настроить',
	telegramStatus: { off: 'Не настроен', setup: 'Режим настройки', configured: 'Настроен' },
	needsToken: 'Нужен токен устройства',
	mcpAvailable: 'Доступен',
	notion: 'Notion',
	notionText: 'Добавляет английские карточки на вашу страницу фраз, под заголовок их сложности.',
	telegram: 'Бот в Telegram',
	telegramText: 'Перешлите сообщение своему боту — и оно станет заметкой со ссылкой.',
	mcp: 'Сервер MCP',
	mcpText:
		'Даёт MCP-клиенту на вашем Mac читать заметки и записывать карточки, по токену устройства.',
	quickAction: 'Быстрое действие на Mac',
	quickActionAvailable: 'Доступно',
	quickActionText: 'Выделите текст в любом приложении на Mac и нажмите сочетание клавиш.',
}
