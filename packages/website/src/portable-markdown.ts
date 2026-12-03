// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { markdownToMdast, type MdastNode } from 'satteri'

import { checkImage, resolveLink } from './links'

interface Edit {
	start: number
	end: number
	text: string
}

type Destination = Extract<MdastNode, { type: 'link' | 'definition' }>

function destinationOffset(body: string, node: Destination) {
	const end = node.position?.end.offset

	const start =
		(node.type === 'link' ? node.children.at(-1)?.position?.end.offset : undefined) ??
		node.position?.start.offset

	if (start === undefined || end === undefined) {
		return -1
	}

	const raw = body.slice(start, end)
	const opening = node.type === 'definition' ? /\]:\s*<?/gu : /\]\(\s*<?/gu

	for (const match of raw.matchAll(opening)) {
		const offset = match.index + match[0].length
		const remainder = raw.slice(offset)
		const after = remainder.slice(node.url.length)

		if (remainder.startsWith(node.url) && /^(?:$|[\s>)])/u.test(after)) {
			return start + offset
		}
	}

	return -1
}

function* destinations(
	node: MdastNode,
): Generator<Destination | Extract<MdastNode, { type: 'image' }>> {
	if (node.type === 'link' || node.type === 'definition' || node.type === 'image') {
		yield node
	}

	if ('children' in node) {
		for (const child of node.children) {
			yield* destinations(child)
		}
	}
}

async function destinationEdit(
	sourcePath: string,
	body: string,
	node: Destination,
): Promise<Edit | null> {
	const text = await resolveLink(sourcePath, node.url, 'markdown')

	if (node.url === text) {
		return null
	}

	const start = destinationOffset(body, node)

	if (start === -1) {
		throw new Error(`${sourcePath}: cannot locate the Markdown destination: ${node.url}`)
	}

	return { start, end: start + node.url.length, text }
}

export async function portableMarkdown(sourcePath: string, body: string): Promise<string> {
	const links: Destination[] = []

	for (const node of destinations(markdownToMdast(body))) {
		if (node.type === 'image') {
			checkImage(sourcePath, node.url)
		} else {
			links.push(node)
		}
	}

	const resolved = await Promise.all(
		links.map(async (node) => destinationEdit(sourcePath, body, node)),
	)

	const edits = resolved.filter((edit) => edit !== null)

	// Apply replacements from right to left, so each offset still refers to the source.
	let result = body

	for (const { start, end, text } of edits.toSorted(
		(first, second) => second.start - first.start,
	)) {
		result = result.slice(0, start) + text + result.slice(end)
	}

	return result
}
