// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { posix } from 'node:path'
import { defineHastPlugin } from 'satteri'

import { checkImage, repositoryRoot, resolveLink } from './links'

export const documentationMarkup = defineHastPlugin({
	name: 'documentation-markup',
	element: {
		filter: ['a', 'img', 'table'],
		async visit(node, ctx) {
			if (ctx.fileURL === undefined) {
				throw new Error('The Markdown source URL is required.')
			}

			const path = posix.relative(repositoryRoot, decodeURIComponent(ctx.fileURL.pathname))

			if (node.tagName === 'table') {
				ctx.wrapNode(node, {
					type: 'element',
					tagName: 'div',
					properties: {
						className: ['table-scroll'],
						role: 'region',
						ariaLabel: 'Table',
						tabIndex: 0,
					},
					children: [],
				})
			}

			const { href, src } = node.properties

			// oxlint-disable-next-line anti-slop/no-runtime-typeof -- HAST properties are union-typed; only a string is a URL.
			if (node.tagName === 'a' && typeof href === 'string') {
				ctx.setProperty(node, 'href', await resolveLink(path, href, 'html'))
			}

			// oxlint-disable-next-line anti-slop/no-runtime-typeof -- HAST properties are union-typed; only a string is a URL.
			if (node.tagName === 'img' && typeof src === 'string') {
				checkImage(path, src)
			}
		},
	},
})
