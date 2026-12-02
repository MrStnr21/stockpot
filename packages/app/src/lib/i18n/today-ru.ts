// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { cardRu } from './card-ru'
import type { Messages } from './en'

export const todayRu: Messages['today'] = {
	title: 'Сегодня',
	emptyTitle: 'Сегодня читать нечего',
	empty:
		'Новых карточек этим утром нет. Сохраните слово, термин или идею сегодня, и завтра в {time} они будут здесь.',
	addNote: 'Добавить заметку',
	progressRead: 'Прочитано {read} из {total}',
	progressCount: '{read} из {total}',
	progressStart: 'Около {minutes} мин',
	progressLeft: 'Осталось около {minutes} мин',
	progressDone: 'Готово за {minutes} мин',
	minutes: '{minutes} мин',
	reasonRepeat: 'Повтор · уровень {level}',
	reasonLeaves: 'Срок истекает: {weekday}',
	reasonResearchNow: 'Срочное исследование · ещё не открыто',
	private: 'Личное',
	draft: 'Черновик',
	unsure: 'Под вопросом',
	readCard: 'Читать карточку',
	actions: {
		understood: 'Понятно',
		deeper: 'Глубже',
		kept: 'Сохранить',
		dismissed: 'Удалить',
	},
	swiping:
		'Смахните вправо, чтобы отметить прочитанным, или влево, чтобы сохранить или удалить. Эти действия доступны и по кнопкам.',
	doneTitle: 'Готово сегодня · {count}',
	done: {
		understood: 'Понятно',
		deeper: 'Глубже',
		kept: 'Сохранено',
		dismissed: 'Удалено',
	},
	doneLevel: 'Уровень {level} сегодня ночью',
	undo: 'Отменить',
	undoNote: 'Отменить действие для «{title}»',
	tomorrowTitle: 'На завтра осталось ещё {count}',
	tomorrowWithTerms: 'На завтра осталось ещё {count}: {terms}.',
	tomorrowRule:
		'Дневной лимит — {limit}. Завтра сначала пойдут повторы, затем карточки, у которых скоро истекает срок.',
	readMore: 'Читать сейчас',
	allReadTitle: 'Всё прочитано',
	allReadCards: {
		one: 'Сегодня утром была {count} карточка.',
		few: 'Сегодня утром было {count} карточки.',
		many: 'Сегодня утром было {count} карточек.',
		other: 'Сегодня утром было {count} карточки.',
	},
	allReadDeeper: {
		one: 'Этой ночью разберём подробнее: {terms}.',
		few: 'Этой ночью разберём подробнее: {terms}.',
		many: 'Этой ночью разберём подробнее: {terms}.',
		other: 'Этой ночью разберём подробнее: {terms}.',
	},
	toasts: {
		failed: 'Не удалось сохранить изменение. Попробуйте ещё раз.',
		unavailable: cardRu.jobsUnavailableToast,
		missing: 'Этой заметки больше нет.',
		moreFailed: 'Не удалось добавить карточки. Попробуйте ещё раз.',
	},
	keysTitle: 'Клавиши',
	keysMove: 'Перейти к соседней карточке',
	offlineTitle: 'Сервер недоступен.',
	offlineBody:
		'Сохранённые карточки можно читать. Действия станут доступны, когда сервер вернётся.',
	week: {
		title: 'Неделя {week}',
		added: 'Добавлено',
		addedDetail: 'записанные заметки',
		read: 'Прочитано',
		readDetail: 'карточки с отметкой «Понятно»',
		kept: 'Сохранено',
		keptDetail: 'теперь в базе',
		archived: 'В архиве без прочтения',
		archivedDetail: 'показаны, но так и не открыты',
		mornings: 'Утро с дайджестом',
		opened: '{day}: дайджест открыт',
		missed: '{day}: дайджест не открыт',
		future: '{day}: ещё не наступил',
		openedCount: 'Утренних дайджестов открыто: {count} из 7',
		repeats: 'Встречалось больше одного раза',
		noRepeats: 'На этой неделе ничего не повторилось.',
		meta: 'Подсчитано на вашем сервере. Движок не использовался.',
	},
}
