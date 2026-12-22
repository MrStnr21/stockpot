// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import { file } from 'bun'

const script = await file(new URL('save-to-stockpot.sh', import.meta.url)).text()

const strings = { Container: 'List', Types: ['com.apple.cocoa.string'] }

/** Puts **Save to stockpot** in the Services menu of any app with text selected. */
const info = {
	CFBundleIdentifier: 'io.github.mrstnr21.stockpot.save',
	CFBundleName: 'Save to stockpot',
	CFBundleShortVersionString: '1.0',
	NSServices: [
		{
			NSMenuItem: { default: 'Save to stockpot' },
			NSMessage: 'runWorkflowAsService',
			NSSendTypes: ['public.utf8-plain-text'],
		},
	],
}

/** One Run Shell Script action that gets the selected text on standard input. */
const workflow = {
	AMApplicationBuild: '346',
	AMApplicationVersion: '2.3',
	AMDocumentVersion: '2',
	actions: [
		{
			action: {
				AMAccepts: { ...strings, Optional: true },
				AMActionVersion: '2.0.3',
				AMApplication: ['Automator'],
				AMParameterProperties: {
					COMMAND_STRING: {},
					CheckedForUserDefaultShell: {},
					inputMethod: {},
					shell: {},
					source: {},
				},
				AMProvides: strings,
				ActionBundlePath: '/System/Library/Automator/Run Shell Script.action',
				ActionName: 'Run Shell Script',
				ActionParameters: {
					COMMAND_STRING: script,
					CheckedForUserDefaultShell: true,
					inputMethod: 0,
					shell: '/bin/bash',
					source: '',
				},
				BundleIdentifier: 'com.apple.RunShellScript',
				CFBundleVersion: '2.0.3',
				CanShowSelectedItemsWhenRun: false,
				CanShowWhenRun: true,
				Category: ['AMCategoryUtilities'],
				'Class Name': 'RunShellScriptAction',
				InputUUID: '6C1B1C5E-6C0B-4A53-8B0B-3A8E5A0F7D01',
				Keywords: ['Shell', 'Script', 'Command', 'Run', 'Unix'],
				OutputUUID: '6C1B1C5E-6C0B-4A53-8B0B-3A8E5A0F7D02',
				UUID: '6C1B1C5E-6C0B-4A53-8B0B-3A8E5A0F7D03',
				UnlocalizedApplications: ['Automator'],
				arguments: {},
				isViewVisible: true,
			},
			isViewVisible: true,
		},
	],
	connectors: {},
	workflowMetaData: {
		serviceInputTypeIdentifier: 'com.apple.Automator.text',
		serviceOutputTypeIdentifier: 'com.apple.Automator.nothing',
		serviceProcessesInput: 0,
		workflowTypeIdentifier: 'com.apple.Automator.servicesMenu',
	},
}

/** The Quick Action's files, by their path in this folder. */
export const quickAction = {
	'Save to stockpot.workflow/Contents/Info.plist': info,
	'Save to stockpot.workflow/Contents/document.wflow': workflow,
}
