// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 The stockpot authors

import type { Widen } from './settings-en'

/*
 * The first run's strings, in English (the DES-5 board copy): mounted as `onboarding` in `en.ts`.
 * How-rows are split where the board sets the middle part in bold; their spaces are part of the text.
 */
export const onboardingEn = {
	title: 'Set up stockpot',
	signInTitle: 'Sign in to stockpot',
	brand: 'stockpot',
	stepOf: 'Step {n} of 5',
	account: {
		title: 'Welcome to stockpot',
		text: 'This server is yours alone. Set a password to keep it that way.',
		code: 'Setup code',
		codeHint: 'The server printed it to its log when it started.',
		password: 'Password',
		passwordHint: 'At least 12 characters.',
		repeat: 'Repeat the password',
		show: 'Show',
		hide: 'Hide',
		create: 'Create account',
		errors: {
			codeMissing: 'Enter the setup code from the server log.',
			wrongCode: 'That is not the setup code in the server log.',
			passwordShort: 'Use at least 12 characters.',
			passwordLong: 'Use at most 1,000 characters.',
			mismatch: 'The passwords do not match.',
		},
	},
	signIn: {
		title: 'Welcome back',
		text: 'Sign in to your stockpot.',
		password: 'Password',
		submit: 'Sign in',
		wrong: 'Wrong password.',
		// English never picks `few` or `many`; they are here to keep the Russian layout (see plural.ts).
		throttled: {
			one: 'Wrong password. Try again in {seconds} second.',
			few: 'Wrong password. Try again in {seconds} seconds.',
			many: 'Wrong password. Try again in {seconds} seconds.',
			other: 'Wrong password. Try again in {seconds} seconds.',
		},
		empty: 'Enter your password.',
	},
	engine: {
		title: 'Connect an engine',
		text: 'An engine suggests categories as you type and writes the cards overnight. With Gemini, a key alone may not be enough: cards use Google Search, and Google may require billing for it.',
		label: 'Gemini API key',
		placeholder: 'Paste the key',
		paste: 'Paste',
		hint: 'It stays on your server. On the free tier Google may use what you send to improve its products.',
		savedHint: 'A key is saved. Paste a new one to replace it.',
		getKeyPre: 'Get a key in ',
		getKeyLink: 'Google AI Studio',
		rejected: 'Google rejected this key. Check that it was copied whole.',
		continue: 'Continue',
		tryAgain: 'Try again',
		skip: 'Skip for now',
	},
	home: {
		title: 'Add stockpot to your Home Screen',
		textPhone: 'On iPhone, notifications only reach apps on the Home Screen.',
		textTablet: 'On iPad, notifications only reach apps on the Home Screen.',
		tapPre: 'Tap ',
		share: 'Share',
		sharePhone: ' in Safari’s toolbar',
		shareTablet: ' next to the address bar',
		choosePre: 'Choose ',
		addToHome: 'Add to Home Screen',
		openPre: 'Open ',
		openApp: 'stockpot',
		openPost: ' from the Home Screen',
		added: 'I’ve added it',
		skip: 'Skip',
	},
	handoff: {
		kicker: 'Next, on your iPhone',
		title: 'Continue on your phone',
		text: 'Home Screen, notifications and the Shortcut are set up on the phone. Tailscale must be on there.',
		qr: 'QR code with the server address',
		scan: 'Scan this with the camera',
		signIn: 'Sign in with the password you just set',
		finish: 'Finish the last three steps there',
		done: 'Done on my phone',
		here: 'Use stockpot here instead',
	},
	notifications: {
		title: 'Get the morning digest',
		text: 'One notification at {time} with the day’s cards, and one when a Research now card is ready. Nothing else.',
		sampleTerms: 'serendipity, Ollama, Idempotency',
		allow: 'Allow notifications',
		notNow: 'Not now',
		continue: 'Continue',
		tryAgain: 'Try again',
		openFromHomeScreen: 'Open stockpot from your Home Screen and sign in there to turn them on.',
	},
	shortcut: {
		title: 'Capture from anywhere',
		text: 'The Shortcut adds stockpot to the share sheet, Siri and the Action button. You paste its setup code once while installing.',
		textLater: 'The Shortcut adds stockpot to the share sheet, Siri and the Action button.',
		sharePre: 'Share any text to ',
		shareTarget: 'Add to stockpot',
		siriPre: 'Or tell Siri ',
		siriPhrase: '“Add to stockpot”',
		skip: 'Skip',
		notAvailable: 'Not available yet',
		later:
			'The Shortcut arrives in a later version. You can install it from Settings › Devices then.',
		continue: 'Continue',
	},
	done: {
		title: 'You’re set',
		text: 'Save your first word, term or idea. Tonight it gets explained, and at {time} it is on Today.',
		account: 'Account',
		geminiConnected: 'Gemini connected',
		geminiSkipped: 'Gemini skipped: Settings › Engines',
		geminiAttention: 'Gemini needs attention: Settings › Engines',
		homeDone: 'On the Home Screen',
		homeSkipped: 'Home Screen skipped',
		notificationsOn: 'Notifications on',
		notificationsOff: 'Notifications off: Settings › App',
		shortcutInstalled: 'Shortcut installed',
		shortcutSkipped: 'Shortcut skipped: Settings › Devices',
		addNote: 'Add your first note',
	},
} as const

/** The first run's strings in any locale. */
export type OnboardingMessages = Widen<typeof onboardingEn>
