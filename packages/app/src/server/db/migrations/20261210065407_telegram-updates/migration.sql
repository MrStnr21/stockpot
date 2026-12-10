CREATE TABLE `telegram_updates` (
	`update_id` integer PRIMARY KEY,
	`user_id` integer NOT NULL,
	`note_id` integer,
	`merged` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_telegram_updates_note_id_notes_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `telegram_updates_created_at_idx` ON `telegram_updates` (`created_at`);