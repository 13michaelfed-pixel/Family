CREATE TABLE `birthdays` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`birthDate` varchar(10) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `birthdays_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `reminder_dispatches` (
	`id` int AUTO_INCREMENT NOT NULL,
	`reminderDate` varchar(10) NOT NULL,
	`sentCount` int NOT NULL DEFAULT 0,
	`attemptedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `reminder_dispatches_id` PRIMARY KEY(`id`),
	CONSTRAINT `reminder_dispatches_reminderDate_unique` UNIQUE(`reminderDate`)
);
--> statement-breakpoint
CREATE TABLE `reminder_subscriptions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`channel` enum('telegram') NOT NULL DEFAULT 'telegram',
	`label` varchar(80) NOT NULL,
	`destination` varchar(120) NOT NULL,
	`enabled` int NOT NULL DEFAULT 1,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `reminder_subscriptions_id` PRIMARY KEY(`id`)
);
