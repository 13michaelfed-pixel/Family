CREATE TABLE `family_notes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`personName` varchar(80) NOT NULL,
	`body` text NOT NULL,
	`deviceId` varchar(100) NOT NULL,
	`deviceLabel` varchar(120) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `family_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `family_recipes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`title` varchar(120) NOT NULL,
	`fromName` varchar(80) NOT NULL,
	`ingredients` text NOT NULL,
	`instructions` text NOT NULL,
	`photoData` mediumtext,
	`deviceId` varchar(100) NOT NULL,
	`deviceLabel` varchar(120) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `family_recipes_id` PRIMARY KEY(`id`)
);
