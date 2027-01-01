// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

/*
 * The opened card as Markdown, for the owner to share or copy. It is built from what the card draws,
 * so it holds the title, the answer and its sources and nothing else: no context, category, status,
 * privacy flag, engine or address of this server.
 */
import type { Block } from '../shared/blocks'
import type { CardSource, CardView } from '../shared/card-view'
import type { CardLayout } from './card-panel'
import { cardFooter, partScreens } from './card-part-screens'
import { headingText, optionPagesNote, shownAddress, type ScreenContext } from './card-screen'

/** A character Markdown would read as markup where the card shows it as it is. */
const markup =
	/\\(?=[!-/:-@[-`{-~]|$)|`|(?<!\s)\*|\*(?!\s)|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|<(?=[a-z/!?])|&(?=#?\w+;)|(?<=\])[([]|(?<=\S)~/giu

/** Code in backticks and bare addresses are literal already; `split` leaves them at the odd places. */
const literal = /(?<literal>`[^`\n]+`|\bhttps?:\/\/[^\s<>]+|\bwww\.[^\s<>]+)/iu

/** In a link's text an address is not a link of its own, so its characters count as markup too. */
const literalInLink = /(?<literal>`[^`\n]+`)/u

/** What opens a heading, quote, list, checkbox, link definition, rule or table at the start of a line. */
const opening = /^(?=#{1,6}(?:\s|$)|>|[-+*](?:\s|$)|\[(?:[^\]]+\]:|[ x]\]\s)|-{3}|[-=:|\s]+$)/iu

function escaped(text: string, kept = literal): string {
	return text
		.split(kept)
		.map((piece, index) => (index % 2 === 1 ? piece : piece.replaceAll(markup, String.raw`\$&`)))
		.join('')
}

/** One line of text that stays a line of text. */
function line(text: string, kept = literal): string {
	const trimmed = text.trim().replaceAll(/\s+/gu, ' ')

	return trimmed === ''
		? ''
		: escaped(trimmed, kept)
				.replace(opening, '\\')
				.replace(/^\d{1,9}(?=[.)](?:\s|$))/u, '$&\\')
}

/** A heading drops number signs at its end unless they are escaped. */
function title(text: string): string {
	return `# ${line(text).replace(/(?<=\s)#+$/u, String.raw`\$&`)}`
}

/** A paragraph keeps its line breaks, and the numbers a worked example gives its steps. */
function paragraph(text: string): string {
	return text
		.split('\n')
		.map((part) => {
			const step = /^\s*(?<number>\d{1,9}[.)])\s+(?<rest>\S.*)$/u.exec(part)?.groups

			return step === undefined ? line(part) : `${step.number} ${line(step.rest)}`
		})
		.join('  \n')
}

/** The fence is longer than any run of backticks in the code. */
function fenced(code: string): string {
	const longest = Math.max(0, ...(code.match(/`+/gu) ?? []).map((run) => run.length))
	const fence = '`'.repeat(Math.max(3, longest + 1))

	return `${fence}\n${code}\n${fence}`
}

/** A link's address may not end the link early. */
function link(name: string, url: string): string {
	const address = url.replaceAll(/[\s()<>\\]/gu, (character) =>
		character === '(' || character === ')'
			? `%${character.codePointAt(0)?.toString(16)}`
			: encodeURIComponent(character),
	)

	const shown = line(name === '' ? shownAddress(url) : name, literalInLink).replaceAll(
		/\\.|[[\]]/gu,
		(found) => (found.startsWith('\\') ? found : `\\${found}`),
	)

	return `[${shown}](${address})`
}

function bullets(items: readonly string[]): string {
	return items.map((item) => `- ${item}`).join('\n')
}

function numbered(items: readonly string[]): string {
	return items.map((item, index) => `${index + 1}. ${item}`).join('\n')
}

function compared(
	block: Extract<Block, { kind: 'compare' }>,
	{ strings }: ScreenContext,
	pagesNote: string | null,
): string[] {
	const options = block.items.map(({ name, pros, cons, source }) => {
		let page = ''

		if (source === null) {
			page = ` (${strings.optionUnchecked})`
		} else if (source !== undefined) {
			// The site alone: the card cuts a long address to one line, and a pasted text cannot.
			const [site = source] = shownAddress(source).split('/')

			page = ` (${link(site, source)})`
		}

		return [
			`**${line(name)}**${page}`,
			`  - ${strings.pros}: ${line(pros)}`,
			`  - ${strings.cons}: ${line(cons)}`,
		].join('\n')
	})

	const hasPages = block.items.some(({ source }) => (source ?? null) !== null)

	return [...(pagesNote !== null && hasPages ? [line(pagesNote)] : []), bullets(options)]
}

function blockBody(block: Block, context: ScreenContext, pagesNote: string | null): string[] {
	switch (block.kind) {
		case 'text': {
			return block.paragraphs.map(paragraph)
		}

		case 'note': {
			return [line(block.text)]
		}

		case 'code': {
			return [fenced(block.text)]
		}

		case 'list':
		case 'tags': {
			return [bullets(block.items.map((item) => line(item)))]
		}

		case 'steps': {
			return [numbered(block.items.map((item) => line(item)))]
		}

		case 'examples': {
			return [
				bullets(
					block.items.map(({ text, translation }) => `*${line(text)}*  \n  ${line(translation)}`),
				),
			]
		}

		case 'pairs': {
			return [bullets(block.items.map(({ name, note }) => `**${line(name)}**: ${line(note)}`))]
		}

		case 'compare': {
			return compared(block, context, pagesNote)
		}

		case 'exercises': {
			const { answer } = context.strings

			return [
				numbered(
					block.items.map((item) => `${line(item.prompt)}  \n   ${answer}: ${line(item.answer)}`),
				),
			]
		}

		default: {
			throw new Error('A card has no such block.')
		}
	}
}

function sourceItem({ title: name, url, supports }: CardSource): string {
	return supports === undefined
		? link(name.trim(), url)
		: `${link(name.trim(), url)}  \n  ${line(supports)}`
}

/** The answer on screen as Markdown, or `null` while the card shows none that can be read. */
export function cardMarkdown(
	view: CardView,
	layout: CardLayout,
	context: ScreenContext,
): string | null {
	const answer: string[] = []

	for (const part of partScreens(view, layout, context)) {
		if (part.kind === 'blocks' && part.card.blocks !== null && part.card.blocks.length > 0) {
			const pagesNote = optionPagesNote(part.card, context.strings)
			const level = part.title === null ? '##' : '###'

			if (part.title !== null) {
				answer.push(`## ${line(part.title)}`)
			}

			for (const [index, block] of part.card.blocks.entries()) {
				if (index > 0 || !part.repeatsTitle) {
					answer.push(`${level} ${headingText(context.strings, block.heading)}`)
				}

				answer.push(...blockBody(block, context, pagesNote))
			}
		}
	}

	if (answer.length === 0) {
		return null
	}

	const sources = cardFooter(view, layout, context).sources ?? []

	return [
		title(view.note.text),
		...answer,
		...(sources.length === 0
			? []
			: [`## ${context.strings.sources}`, bullets(sources.map((source) => sourceItem(source)))]),
	].join('\n\n')
}
