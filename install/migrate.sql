ALTER TABLE `calcms_audio_recordings`
  DROP COLUMN md5,
  ADD COLUMN processed tinyint(1) NULL DEFAULT '0',
  ADD COLUMN modified_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN mastered tinyint(1) NULL DEFAULT '0',
  ADD COLUMN rmsLeft float NULL,
  ADD COLUMN audioDuration float NULL DEFAULT '0' AFTER size,
  ADD COLUMN rmsRight float NULL,
  ADD COLUMN eventDuration int(11) NULL DEFAULT '0',
  CHANGE COLUMN created_at created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHANGE COLUMN size size bigint(20) unsigned NOT NULL DEFAULT '0' AFTER created_at;

ALTER TABLE `calcms_playout`
  DROP COLUMN relpay_gain,
  ADD INDEX modified_at (modified_at),
  ADD COLUMN replay_gain float NULL AFTER rms_image,
  ADD COLUMN modified_at datetime NULL,
  ADD COLUMN updated_at datetime NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE `calcms_roles`
  ADD COLUMN read_playout tinyint(1) unsigned NOT NULL AFTER delete_audio_recordings;

ALTER TABLE `calcms_series_events`
  ADD INDEX pse (studio_id,project_id,event_id);

ALTER TABLE `calcms_series_schedule`
  CHANGE COLUMN start_offset start_offset int(11) NULL DEFAULT '0',
  CHANGE COLUMN nextDay nextDay int(11) NULL DEFAULT '0';

ALTER TABLE `calcms_audio_recordings`
  CHANGE COLUMN modified_at modified_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP;

ALTER TABLE `calcms_event_history`
  CHANGE COLUMN created_at created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE `calcms_events`
  CHANGE COLUMN created_at created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE `calcms_images`
  CHANGE COLUMN created_at created_at datetime NULL DEFAULT CURRENT_TIMESTAMP,
  CHANGE COLUMN modified_at modified_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP;

ALTER TABLE `calcms_roles`
  CHANGE COLUMN modified_at modified_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  CHANGE COLUMN created_at created_at timestamp NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE `calcms_series`
  CHANGE COLUMN created_at created_at timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  CHANGE COLUMN modified_at modified_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP;

ALTER TABLE `calcms_studios`
  CHANGE COLUMN created_at created_at timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  CHANGE COLUMN modified_at modified_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP;

ALTER TABLE `calcms_user_events`
  CHANGE COLUMN modified_at modified_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP;

ALTER TABLE `calcms_user_roles`
  CHANGE COLUMN created_at created_at timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  CHANGE COLUMN modified_at modified_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP;

ALTER TABLE `calcms_user_series`
  CHANGE COLUMN modified_at modified_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP;

ALTER TABLE `calcms_users`
  CHANGE COLUMN created_at created_at timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  CHANGE COLUMN modified_at modified_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP;

ALTER TABLE `calcms_audio_recordings`
  CHANGE COLUMN processed processed tinyint(1) NOT NULL DEFAULT '0',
  CHANGE COLUMN modified_at modified_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP,
  CHANGE COLUMN mastered mastered tinyint(1) NOT NULL DEFAULT '0',
  CHANGE COLUMN eventDuration eventDuration int(11) NOT NULL DEFAULT '0',
  CHANGE COLUMN rmsLeft rmsLeft float NOT NULL,
  CHANGE COLUMN rmsRight rmsRight float NOT NULL,
  CHANGE COLUMN audioDuration audioDuration float NOT NULL DEFAULT '0';

ALTER TABLE `calcms_events`
  ADD COLUMN draft tinyint(1) unsigned NOT NULL DEFAULT '0' AFTER recurrence_count;

ALTER TABLE `calcms_users`
  CHANGE COLUMN email email varchar(300) NOT NULL;

ALTER TABLE `calcms_events` ADD COLUMN `series_image` VARCHAR(200)  DEFAULT NULL AFTER `draft`;

ALTER TABLE `calcms_events` ADD COLUMN `image_label` VARCHAR(200)  DEFAULT NULL AFTER `series_image`,
 ADD COLUMN `series_image_label` VARCHAR(200)  DEFAULT NULL AFTER `image_label`;

ALTER TABLE `calcms_playout`
  CHANGE COLUMN `modified_at` `modified_at` datetime  DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE `calcms_images`
  ADD COLUMN public tinyint(1) unsigned NULL DEFAULT '0',
  ADD COLUMN licence varchar(300) NULL AFTER project_id;

ALTER TABLE `calcms_event_history`
  CHANGE COLUMN draft draft tinyint(1) unsigned NOT NULL DEFAULT '0',
  ADD COLUMN series_image_label varchar(200) NULL,
  ADD COLUMN series_image varchar(200) NULL AFTER draft,
  ADD COLUMN recurrence_count int(10) unsigned NOT NULL DEFAULT '0' AFTER project_id,
  ADD COLUMN image_label varchar(200) NULL;

-- 2018-06-18 refactor columns

ALTER TABLE `calcms_audio_recordings`
CHANGE COLUMN `created_by` `created_by` VARCHAR(100) NOT NULL AFTER `processed`,
CHANGE COLUMN `created_at` `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER `created_by`;

ALTER TABLE `calcms_events`
CHANGE COLUMN `program` `program` VARCHAR(40) NULL DEFAULT NULL AFTER `end`,
CHANGE COLUMN `series_name` `series_name` VARCHAR(40) NULL DEFAULT NULL AFTER `program`,
CHANGE COLUMN `episode` `episode` INT(10) UNSIGNED NULL DEFAULT NULL AFTER `title`,
CHANGE COLUMN `html_content` `html_content` LONGTEXT NULL DEFAULT NULL AFTER `content`,
CHANGE COLUMN `end_date` `end_date` DATE NOT NULL AFTER `start_date`,
CHANGE COLUMN `archive_url` `archive_url` VARCHAR(300) NULL DEFAULT NULL AFTER `podcast_url`,
CHANGE COLUMN `html_topic` `html_topic` LONGTEXT NULL DEFAULT NULL AFTER `user_excerpt`,
CHANGE COLUMN `draft` `draft` TINYINT(1) UNSIGNED NOT NULL DEFAULT '0' AFTER `archived`,
CHANGE COLUMN `recurrence` `recurrence` INT(11) NULL DEFAULT '0' AFTER `recurrence_count`,
CHANGE COLUMN `image` `image` VARCHAR(200) NULL DEFAULT NULL AFTER `recurrence`,
CHANGE COLUMN `image_label` `image_label` VARCHAR(200) NULL DEFAULT NULL AFTER `image`,
CHANGE COLUMN `created_at` `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER `series_image_label`,
CHANGE COLUMN `modified_by` `modified_by` VARCHAR(20) NULL DEFAULT NULL AFTER `created_at`,
CHANGE COLUMN `modified_at` `modified_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `modified_by`,
CHANGE COLUMN `reference` `reference` VARCHAR(300) NULL DEFAULT NULL AFTER `modified_at`,
CHANGE COLUMN `disable_event_sync` `disable_event_sync` TINYINT(1) UNSIGNED NULL DEFAULT NULL AFTER `reference`;

ALTER TABLE `calcms_images`
CHANGE COLUMN `project_id` `project_id` INT(10) UNSIGNED NOT NULL AFTER `id`,
CHANGE COLUMN `studio_id` `studio_id` INT(10) UNSIGNED NULL DEFAULT NULL AFTER `project_id`,
CHANGE COLUMN `filename` `filename` VARCHAR(64) NOT NULL AFTER `studio_id`,
CHANGE COLUMN `name` `name` VARCHAR(300) NULL DEFAULT NULL AFTER `filename`,
CHANGE COLUMN `licence` `licence` VARCHAR(300) NULL DEFAULT NULL AFTER `description`,
CHANGE COLUMN `public` `public` TINYINT(1) UNSIGNED NULL DEFAULT '0' AFTER `licence`,
CHANGE COLUMN `created_at` `created_at` DATETIME NULL DEFAULT CURRENT_TIMESTAMP AFTER `modified_by`;

ALTER TABLE `calcms_roles`
CHANGE COLUMN `project_id` `project_id` TINYINT(1) UNSIGNED NOT NULL AFTER `id`,
CHANGE COLUMN `studio_id` `studio_id` INT(10) UNSIGNED NOT NULL AFTER `project_id`,
CHANGE COLUMN `level` `level` TINYINT(3) UNSIGNED NOT NULL DEFAULT '0' AFTER `role`,
CHANGE COLUMN `read_role` `read_role` TINYINT(1) UNSIGNED NULL DEFAULT NULL AFTER `level`,
CHANGE COLUMN `update_role` `update_role` TINYINT(1) UNSIGNED NULL DEFAULT NULL AFTER `read_role`,
CHANGE COLUMN `read_user_role` `read_user_role` TINYINT(1) UNSIGNED NULL DEFAULT NULL AFTER `update_role`,
CHANGE COLUMN `delete_user` `delete_user` TINYINT(1) UNSIGNED NULL DEFAULT NULL AFTER `update_user`,
CHANGE COLUMN `update_user_role` `update_user_role` TINYINT(1) UNSIGNED NULL DEFAULT NULL AFTER `delete_user`,
CHANGE COLUMN `create_project` `create_project` TINYINT(1) UNSIGNED NOT NULL AFTER `disable_user`,
CHANGE COLUMN `read_project` `read_project` TINYINT(1) UNSIGNED NOT NULL AFTER `create_project`,
CHANGE COLUMN `update_project` `update_project` TINYINT(1) UNSIGNED NOT NULL AFTER `read_project`,
CHANGE COLUMN `delete_project` `delete_project` TINYINT(1) UNSIGNED NOT NULL AFTER `update_project`,
CHANGE COLUMN `assign_project_studio` `assign_project_studio` TINYINT(1) UNSIGNED NOT NULL AFTER `delete_project`,
CHANGE COLUMN `create_studio` `create_studio` TINYINT(1) UNSIGNED NOT NULL AFTER `assign_project_studio`,
CHANGE COLUMN `read_studio` `read_studio` TINYINT(1) UNSIGNED NOT NULL AFTER `create_studio`,
CHANGE COLUMN `delete_studio` `delete_studio` TINYINT(1) UNSIGNED NOT NULL AFTER `update_studio`,
CHANGE COLUMN `read_studio_timeslot_schedule` `read_studio_timeslot_schedule` TINYINT(1) UNSIGNED NOT NULL AFTER `delete_studio`,
CHANGE COLUMN `update_studio_timeslot_schedule` `update_studio_timeslot_schedule` TINYINT(1) UNSIGNED NOT NULL AFTER `read_studio_timeslot_schedule`,
CHANGE COLUMN `update_series_template` `update_series_template` TINYINT(1) UNSIGNED NOT NULL AFTER `delete_series`,
CHANGE COLUMN `assign_series_member` `assign_series_member` TINYINT(1) UNSIGNED NOT NULL AFTER `update_series_template`,
CHANGE COLUMN `remove_series_member` `remove_series_member` TINYINT(1) UNSIGNED NOT NULL AFTER `assign_series_member`,
CHANGE COLUMN `scan_series_events` `scan_series_events` TINYINT(1) UNSIGNED NOT NULL AFTER `remove_series_member`,
CHANGE COLUMN `assign_series_events` `assign_series_events` TINYINT(1) UNSIGNED NOT NULL AFTER `scan_series_events`,
CHANGE COLUMN `read_schedule` `read_schedule` TINYINT(1) UNSIGNED NOT NULL AFTER `assign_series_events`,
CHANGE COLUMN `update_schedule` `update_schedule` TINYINT(1) UNSIGNED NOT NULL AFTER `read_schedule`,
CHANGE COLUMN `delete_schedule` `delete_schedule` TINYINT(1) UNSIGNED NOT NULL AFTER `update_schedule`,
CHANGE COLUMN `create_event_from_schedule` `create_event_from_schedule` TINYINT(1) UNSIGNED NOT NULL AFTER `create_event`,
CHANGE COLUMN `create_event_of_series` `create_event_of_series` TINYINT(1) UNSIGNED NOT NULL AFTER `create_event_from_schedule`,
CHANGE COLUMN `update_event_after_week` `update_event_after_week` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_time`,
CHANGE COLUMN `update_event_field_title` `update_event_field_title` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_after_week`,
CHANGE COLUMN `update_event_field_title_extension` `update_event_field_title_extension` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_field_title`,
CHANGE COLUMN `update_event_field_excerpt` `update_event_field_excerpt` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_field_title_extension`,
CHANGE COLUMN `update_event_field_description` `update_event_field_description` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_field_content`,
CHANGE COLUMN `update_event_field_topic` `update_event_field_topic` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_field_description`,
CHANGE COLUMN `update_event_field_episode` `update_event_field_episode` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_field_topic`,
CHANGE COLUMN `update_event_field_excerpt_extension` `update_event_field_excerpt_extension` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_field_episode`,
CHANGE COLUMN `update_event_field_image` `update_event_field_image` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_field_excerpt_extension`,
CHANGE COLUMN `update_event_field_podcast_url` `update_event_field_podcast_url` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_field_image`,
CHANGE COLUMN `update_event_field_archive_url` `update_event_field_archive_url` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_field_podcast_url`,
CHANGE COLUMN `update_event_status_draft` `update_event_status_draft` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_status_rerun`,
CHANGE COLUMN `update_event_status_live` `update_event_status_live` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_status_draft`,
CHANGE COLUMN `update_event_status_playout` `update_event_status_playout` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_status_live`,
CHANGE COLUMN `update_event_status_archived` `update_event_status_archived` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_status_playout`,
CHANGE COLUMN `create_image` `create_image` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_status_archived`,
CHANGE COLUMN `update_image_own` `update_image_own` TINYINT(1) UNSIGNED NOT NULL AFTER `create_image`,
CHANGE COLUMN `created_at` `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP AFTER `read_playout`,
CHANGE COLUMN `create_download` `create_download` TINYINT(1) UNSIGNED NOT NULL AFTER `created_at`,
CHANGE COLUMN `modified_at` `modified_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `create_download`;

ALTER TABLE `calcms_series_dates`
CHANGE COLUMN `project_id` `project_id` INT(10) UNSIGNED NOT NULL AFTER `id`,
CHANGE COLUMN `studio_id` `studio_id` INT(10) UNSIGNED NOT NULL AFTER `project_id`;

ALTER TABLE `calcms_series_events`
CHANGE COLUMN `project_id` `project_id` INT(10) UNSIGNED NOT NULL FIRST,
CHANGE COLUMN `studio_id` `studio_id` INT(12) UNSIGNED NOT NULL AFTER `project_id`;

ALTER TABLE `calcms_series_schedule`
CHANGE COLUMN `project_id` `project_id` INT(10) UNSIGNED NOT NULL DEFAULT '1' AFTER `id`,
CHANGE COLUMN `studio_id` `studio_id` INT(10) UNSIGNED NULL DEFAULT NULL AFTER `project_id`;

ALTER TABLE `calcms_studios`
CHANGE COLUMN `image` `image` VARCHAR(200) NOT NULL AFTER `stream`;

ALTER TABLE `calcms_studio_timeslot_dates`
CHANGE COLUMN `project_id` `project_id` INT(10) UNSIGNED NOT NULL FIRST,
CHANGE COLUMN `schedule_id` `schedule_id` INT(10) UNSIGNED NOT NULL AFTER `studio_id`,
DROP PRIMARY KEY,
ADD PRIMARY KEY USING BTREE (`project_id`, `studio_id`, `start`, `end`);

ALTER TABLE `calcms_studio_timeslot_schedule`
CHANGE COLUMN `project_id` `project_id` INT(10) UNSIGNED NOT NULL AFTER `id`;

ALTER TABLE `calcms_user_events`
CHANGE COLUMN `modified_by` `modified_by` TIMESTAMP NOT NULL DEFAULT '0000-00-00 00:00:00' AFTER `location`,
CHANGE COLUMN `modified_at` `modified_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `modified_by`;

ALTER TABLE `calcms_user_roles`
CHANGE COLUMN `project_id` `project_id` INT(10) UNSIGNED NOT NULL AFTER `id`,
CHANGE COLUMN `studio_id` `studio_id` INT(10) UNSIGNED NOT NULL DEFAULT '0' AFTER `project_id`;

ALTER TABLE `calcms_users`
CHANGE COLUMN `email` `email` VARCHAR(300) NOT NULL AFTER `full_name`,
CHANGE COLUMN `pass` `pass` VARCHAR(100) NOT NULL AFTER `email`,
CHANGE COLUMN `created_at` `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP AFTER `created_by`,
CHANGE COLUMN `modified_at` `modified_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `created_at`;

ALTER TABLE `calcms_user_series`
CHANGE COLUMN `project_id` `project_id` INT(10) UNSIGNED NOT NULL AFTER `id`,
CHANGE COLUMN `studio_id` `studio_id` INT(10) UNSIGNED NOT NULL AFTER `project_id`;

ALTER TABLE `calcms_user_stats`
ADD COLUMN `upload_file` INT(10) UNSIGNED NULL DEFAULT 0 AFTER `delete_series`,
ADD COLUMN `download_file` INT(10) UNSIGNED NULL DEFAULT 0 AFTER `upload_file`;

ALTER TABLE `calcms_user_settings`
ADD COLUMN `project_id` INT(10) UNSIGNED NULL AFTER `calendar_fontsize`,
ADD COLUMN `studio_id` INT(10) UNSIGNED NULL AFTER `project_id`;

ALTER TABLE `calcms_series`
ADD COLUMN `predecessor_id` INT(10) NULL AFTER `has_single_events`;

CREATE TABLE `calcms_user_default_studios` (
  `id` INT(11) NOT NULL AUTO_INCREMENT,
  `user` VARCHAR(50) NOT NULL,
  `project_id` INT(11) NOT NULL,
  `studio_id` INT(11) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `user` (`user` ASC));

ALTER TABLE `calcms_series`
ADD COLUMN `content_format` VARCHAR(45) NULL AFTER `predecessor_id`;

ALTER TABLE `calcms_events`
ADD COLUMN `content_format` VARCHAR(45) NULL DEFAULT NULL AFTER `disable_event_sync`;

ALTER TABLE `calcms_roles`
ADD COLUMN `update_event_field_content_format` TINYINT(1) UNSIGNED NOT NULL AFTER `modified_at`;

ALTER TABLE `calcms_events`
ADD COLUMN `listen_key` VARCHAR(100) NULL;

ALTER TABLE `calcms_audio_recordings`
ADD COLUMN `active` TINYINT(1) NOT NULL DEFAULT 0 AFTER `event_id`;

ALTER TABLE `calcms_audio_recordings`
ADD INDEX `active_index` (`active`);

ALTER TABLE `calcms_events`
DROP COLUMN `category_count`,
DROP COLUMN `category`,
DROP INDEX `category` ;

ALTER TABLE `calcms_event_history`
DROP COLUMN `category_count`,
DROP COLUMN `category`,
DROP INDEX `category` ;

ALTER TABLE calcms_user_series DROP COLUMN active;

CREATE TABLE `calcms_help_texts` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `project_id` INT UNSIGNED NOT NULL,
  `studio_id` INT UNSIGNED NOT NULL,
  `lang` VARCHAR(5) NOT NULL,
  `table` VARCHAR(45) NOT NULL,
  `column` VARCHAR(45) NOT NULL,
  `text` TEXT(500) NOT NULL,
  PRIMARY KEY (`id`));

ALTER TABLE `calcms_roles` ADD COLUMN `edit_help_texts` INT(1) UNSIGNED NOT NULL;

-- admin roles
ALTER TABLE `calcms_roles` ADD COLUMN `admin` INT(1) UNSIGNED NOT NULL DEFAULT 0 AFTER `level`;
update calcms_roles set admin=1 where role = 'Admin';

ALTER TABLE calcms_studios DROP COLUMN google_calendar;

ALTER TABLE `calcms`.`calcms_users`
CHANGE COLUMN `name` `name` VARCHAR(100) NOT NULL ,
CHANGE COLUMN `full_name` `full_name` VARCHAR(100) NULL DEFAULT NULL ,
CHANGE COLUMN `created_by` `created_by` VARCHAR(100) NULL DEFAULT NULL ;

ALTER TABLE `calcms`.`calcms_user_sessions`
CHANGE COLUMN `user` `user` VARCHAR(100) NOT NULL ;

ALTER TABLE `calcms`.`calcms_user_settings`
CHANGE COLUMN `user` `user` VARCHAR(100) CHARACTER SET 'latin1' NOT NULL ;

ALTER TABLE `calcms`.`calcms_user_stats`
CHANGE COLUMN `user` `user` VARCHAR(100) NOT NULL ;

ALTER TABLE `calcms`.`calcms_user_default_studios`
CHANGE COLUMN `user` `user` VARCHAR(100) NOT NULL ;

ALTER TABLE `calcms`.`calcms_user_day_start`
CHANGE COLUMN `user` `user` VARCHAR(100) NOT NULL ;

ALTER TABLE `calcms`.`calcms_images`
CHANGE COLUMN `created_by` `created_by` VARCHAR(100) NULL DEFAULT NULL ,
CHANGE COLUMN `modified_by` `modified_by` VARCHAR(100) NULL DEFAULT NULL ;

ALTER TABLE `calcms`.`calcms_events`
CHANGE COLUMN `modified_by` `modified_by` VARCHAR(100) NULL DEFAULT NULL ;

ALTER TABLE `calcms`.`calcms_event_history`
CHANGE COLUMN `modified_by` `modified_by` VARCHAR(100) NULL DEFAULT NULL ;

ALTER TABLE `calcms`.`calcms_comments`
CHANGE COLUMN `author` `author` VARCHAR(100) NULL DEFAULT NULL ,
CHANGE COLUMN `email` `email` VARCHAR(100) NULL DEFAULT NULL ;

ALTER TABLE `calcms`.`calcms_user_selected_events`
CHANGE COLUMN `user` `user` VARCHAR(100) NOT NULL ;

-- remove dirs from images
update calcms_events set image = replace(image , '/agenda_files/media/images/', '') where image like '%/agenda_files/media/images/%';
update calcms_events set image = replace(image , '/agenda_files/media/icons/', '')  where image like '%/agenda_files/media/icons/%';
update calcms_events set image = replace(image , '/agenda_files/media/thumbs/', '') where image like '%/agenda_files/media/thumbs/%';

update calcms_series set image = replace(image , '/agenda_files/media/images/', '') where image like '%/agenda_files/media/images/%';
update calcms_series set image = replace(image , '/agenda_files/media/icons/', '')  where image like '%/agenda_files/media/icons/%';
update calcms_series set image = replace(image , '/agenda_files/media/thumbs/', '') where image like '%/agenda_files/media/thumbs/%';

-- add day of month to studio schedules
ALTER TABLE `calcms`.`calcms_studio_timeslot_schedule`
ADD COLUMN `period_type` VARCHAR(45) NOT NULL AFTER `end_date`,
ADD COLUMN `weekday` INT UNSIGNED NULL AFTER `period_type`,
ADD COLUMN `week_of_month` INT UNSIGNED NULL AFTER `weekday`,
ADD COLUMN `month` INT UNSIGNED NULL AFTER `week_of_month`,
CHANGE COLUMN `frequency` `frequency` INT UNSIGNED NULL ;

update `calcms_studio_timeslot_schedule` set period_type = 'days' where period_type = '';

CREATE INDEX idx_covering ON calcms_events (start, end, id);

UPDATE calcms_images  SET modified_at = '2000-01-01 00:00:00' WHERE modified_at <= '2000-01-01 00:00:00';

-- 2025-05-21 remove manual assignment cols and remove duplicates

drop table calcms_series_events_clean;
CREATE TABLE calcms_series_events_clean AS
SELECT project_id, studio_id, series_id, event_id
FROM calcms_series_events
GROUP BY project_id, studio_id, series_id, event_id;
RENAME TABLE calcms_series_events TO calcms_series_events_old,
             calcms_series_events_clean TO calcms_series_events;

-- 2026-10-04 add role update_event_after_day

ALTER TABLE `calcms`.`calcms_roles`
ADD COLUMN `update_event_after_day` TINYINT(1) UNSIGNED NOT NULL AFTER `update_event_time`;

-- 2026-12-10 Rechtemodell: Admins je Bereich, Rollen je Studio, Mitglieder verwalten
--
-- Vorher:
--   * Backup erstellen (install/backup.sh), die Tabellen sind MyISAM (keine Transaktion).
--   * Namen der globalen Admins ermitteln und in config.cgi eintragen:
--         SELECT id, name FROM calcms_users WHERE id IN (4, 17);
--         <permissions>
--             global_admins   name1, name2
--         </permissions>
--   * @global_admin_ids unten auf dieselben Nutzer setzen.
-- Nachher: Apache neu starten (die Rollen-Spalten werden im Prozess zwischengespeichert).

SET @global_admin_ids = '4,17';
SET @old_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = '';

-- ungueltige Datumswerte, sonst scheitern die ALTER TABLE im strikten Modus
UPDATE calcms_roles SET created_at = NULL WHERE CAST(created_at AS CHAR) = '0000-00-00 00:00:00';

-- Admins fuer Projekte und Studios (ohne Rollen, ohne Rechte, nur die Zuordnung)
CREATE TABLE IF NOT EXISTS calcms_project_admins (
    project_id int unsigned NOT NULL,
    user_id    int unsigned NOT NULL,
    created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (project_id, user_id),
    KEY user_id (user_id)
);

CREATE TABLE IF NOT EXISTS calcms_studio_admins (
    project_id int unsigned NOT NULL,
    studio_id  int unsigned NOT NULL,
    user_id    int unsigned NOT NULL,
    created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (project_id, studio_id, user_id),
    KEY user_id (user_id)
);

-- Mitglieder aller Rollen mit "admin" im Namen werden Studio-Admins (ohne globale Admins).
-- Danach hat der Name keine Bedeutung mehr.
INSERT IGNORE INTO calcms_studio_admins (project_id, studio_id, user_id)
    SELECT DISTINCT ur.project_id, ur.studio_id, ur.user_id
    FROM   calcms_user_roles ur
    JOIN   calcms_roles r ON r.id = ur.role_id
    WHERE  LOWER(r.role) LIKE '%admin%'
    AND    NOT FIND_IN_SET(ur.user_id, @global_admin_ids);

DELETE ur FROM calcms_user_roles ur
    JOIN calcms_roles r ON r.id = ur.role_id
    WHERE LOWER(r.role) LIKE '%admin%';
DELETE FROM calcms_roles WHERE LOWER(role) LIKE '%admin%';

-- Zuweisungen auf nicht mehr vorhandene Rollen
DELETE ur FROM calcms_user_roles ur
    LEFT JOIN calcms_roles r ON r.id = ur.role_id
    WHERE r.id IS NULL;

-- Mitglieder sehen / verwalten ersetzt die einzelnen Nutzer- und Rollenrechte.
-- Wer Nutzer anlegen durfte, darf jetzt auch Rollen vergeben.
ALTER TABLE calcms_roles
    ADD COLUMN read_members   tinyint unsigned NOT NULL DEFAULT 0,
    ADD COLUMN manage_members tinyint unsigned NOT NULL DEFAULT 0;
UPDATE calcms_roles SET manage_members = 1 WHERE create_user = 1 OR update_user_role = 1;
UPDATE calcms_roles SET read_members   = 1 WHERE read_user = 1 OR read_user_role = 1 OR manage_members = 1;

-- Rechte, die es in Rollen nicht mehr gibt: Rollen verwalten nur Admins,
-- Projekt- und Studio-Stammdaten sowie Nutzer loeschen nur globale Admins
ALTER TABLE calcms_roles
    DROP COLUMN admin,
    DROP COLUMN read_role,
    DROP COLUMN update_role,
    DROP COLUMN read_user_role,
    DROP COLUMN update_user_role,
    DROP COLUMN read_user,
    DROP COLUMN create_user,
    DROP COLUMN update_user,
    DROP COLUMN disable_user,
    DROP COLUMN delete_user,
    DROP COLUMN create_project,
    DROP COLUMN update_project,
    DROP COLUMN delete_project,
    DROP COLUMN assign_project_studio,
    DROP COLUMN create_studio,
    DROP COLUMN update_studio,
    DROP COLUMN delete_studio;

-- Rang 1..99, Rollennamen eindeutig je Projekt und Studio
UPDATE calcms_roles SET level = 1  WHERE level < 1;
UPDATE calcms_roles SET level = 99 WHERE level > 99;
ALTER TABLE calcms_roles
    DROP INDEX role_2,
    ADD UNIQUE KEY project_studio_role (project_id, studio_id, role),
    MODIFY project_id int unsigned NOT NULL,
    MODIFY level tinyint unsigned NOT NULL DEFAULT 1;
-- ab MySQL 8.0.16 wird CHECK durchgesetzt
ALTER TABLE calcms_roles ADD CONSTRAINT level_range CHECK (level BETWEEN 1 AND 99);

SET SESSION sql_mode = @old_sql_mode;

-- nur Testsystem, falls der Block vom 2026-12-05 dort schon eingespielt wurde:
-- DELETE FROM calcms_project_admins;
-- ALTER TABLE calcms_users DROP COLUMN global_admin;

-- 2026-12-11 Hilfetexte sind global (fuer alle Projekte und Studios), bearbeiten nur globale Admins.
-- Je Sprache und Feld bleibt der zuletzt gespeicherte Text (hoechste id).
-- Vorher pruefen, welche Texte sich je Studio unterscheiden:
--   SELECT lang, `column`, project_id, studio_id, text FROM calcms_help_texts ORDER BY lang, `column`, id;
DELETE h FROM calcms_help_texts h
    JOIN calcms_help_texts n
      ON n.lang = h.lang AND n.`table` = h.`table` AND n.`column` = h.`column` AND n.id > h.id;
ALTER TABLE calcms_help_texts
    DROP COLUMN project_id,
    DROP COLUMN studio_id,
    ADD UNIQUE KEY lang_table_column (lang, `table`, `column`);
ALTER TABLE calcms_roles DROP COLUMN edit_help_texts;

-- Bilder: filename muss eindeutig sein (siehe Abschnitt 5)
-- SELECT filename, count(*) FROM calcms_images GROUP BY filename HAVING count(*)>1;

-- 2026-12-11 Benutzereinstellungen: nur noch die Sprache.
-- Farben gelten global (css/default.css); Kalenderzeitraum und Projekt/Studio merkt sich der Browser.
ALTER TABLE calcms_user_settings
    DROP COLUMN colors,
    DROP COLUMN period,
    DROP COLUMN project_id,
    DROP COLUMN studio_id,
    DROP COLUMN calendar_fontsize;
DROP TABLE IF EXISTS calcms_user_default_studios;

-- 2026-12-11 eigene E-Mail-Adresse aendern: offene Anfragen bis zur Bestaetigung
CREATE TABLE IF NOT EXISTS calcms_email_changes (
    id         int unsigned NOT NULL AUTO_INCREMENT,
    user_id    int unsigned NOT NULL,
    email      varchar(300) NOT NULL,
    token      varchar(100) NOT NULL,
    created_at datetime NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY user_id (user_id),
    UNIQUE KEY token (token)
);

-- 2026-12-11 Redaktionen erinnern: eigenes Recht und Protokoll der gesendeten Erinnerungen.
-- Das Recht bekommen zunaechst alle Rollen, die Sendungen lesen duerfen (wie bisher); Admins koennen es danach einschraenken.
ALTER TABLE calcms_roles ADD COLUMN notify_events tinyint unsigned NOT NULL DEFAULT 0;
UPDATE calcms_roles SET notify_events = 1 WHERE read_event = 1;
CREATE TABLE IF NOT EXISTS calcms_event_notifications (
    id         int unsigned NOT NULL AUTO_INCREMENT,
    project_id int unsigned NOT NULL,
    studio_id  int unsigned NOT NULL,
    series_id  int unsigned NOT NULL,
    event_id   int unsigned NOT NULL,
    sent_at    datetime NOT NULL,
    sent_by    varchar(100) NOT NULL,
    recipients text NOT NULL,
    subject    varchar(200) NOT NULL,
    PRIMARY KEY (id),
    KEY event (project_id, studio_id, event_id)
);

-- 2026-12-12 Ansichtseinstellungen je Nutzer als JSON, gelten in jedem Browser (lib/calcms/user_settings.pm,
-- z. B. Spalten und Filter der Sendungsliste)
ALTER TABLE calcms_user_settings ADD COLUMN prefs text NULL AFTER language;

-- 2026-12-13 Uebernahmen: Sendeplan mit Quelle (andere Sendereihe/Studio/Projekt oder dieselbe Sendereihe
-- zeitversetzt), voreingestellte Quelle je Sendereihe und Protokoll der uebernommenen Sendungen
-- (lib/calcms/takeovers.pm)
ALTER TABLE calcms_series_schedule
    ADD COLUMN source_project_id int unsigned NULL,
    ADD COLUMN source_studio_id  int unsigned NULL,
    ADD COLUMN source_series_id  int unsigned NULL,
    ADD COLUMN source_max_days   int unsigned NOT NULL DEFAULT 14,
    ADD KEY source_series_id (source_series_id);
ALTER TABLE calcms_series
    ADD COLUMN source_project_id int unsigned NULL,
    ADD COLUMN source_studio_id  int unsigned NULL,
    ADD COLUMN source_series_id  int unsigned NULL;
CREATE TABLE IF NOT EXISTS calcms_event_takeovers (
    id                 int unsigned NOT NULL AUTO_INCREMENT,
    project_id         int unsigned NOT NULL,
    studio_id          int unsigned NOT NULL,
    series_id          int unsigned NOT NULL,
    event_id           int unsigned NOT NULL,
    schedule_id        int unsigned NOT NULL,
    source_event_id    int unsigned NOT NULL,
    source_modified_at datetime NULL,
    audio_path         varchar(300) NULL,
    locked             tinyint unsigned NOT NULL DEFAULT 0,
    synced_at          datetime NOT NULL,
    synced_by          varchar(100) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY event_id (event_id),
    KEY source_event_id (source_event_id),
    KEY schedule_id (schedule_id)
);

-- 2026-12-18 Plantermine und Dienste: start/end als datetime wie calcms_events und calcms_studio_timeslot_dates
-- (timestamp haengt von der Zeitzone der Verbindung ab und endet am 2038-01-19). MariaDB rechnet beim Umstellen
-- mit der Zeitzone der Sitzung um: dieselbe wie in der Konfiguration (config.cgi, date.time_zone), damit die
-- Werte so bleiben, wie die Anwendung sie sieht. Vorher pruefen: SELECT @@time_zone, NOW(); nach dem SET
-- muss NOW() die Ortszeit zeigen (sonst fehlen die Zeitzonen-Tabellen: mysql_tzinfo_to_sql).
SET time_zone = 'Europe/Berlin';
-- Nulldaten aus dem alten Standardwert: wie unten NO_ZERO_DATE / NO_ZERO_IN_DATE fuer die Umstellung abschalten
SET @calcms_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = TRIM(BOTH ',' FROM REPLACE(REPLACE(CONCAT(',', @@SESSION.sql_mode, ','),
    ',NO_ZERO_IN_DATE,', ','), ',NO_ZERO_DATE,', ','));
ALTER TABLE calcms_series_dates
    MODIFY `start` datetime NOT NULL,
    MODIFY `end`   datetime NOT NULL;
ALTER TABLE calcms_work_dates
    MODIFY `start` datetime NOT NULL,
    MODIFY `end`   datetime NOT NULL;
SET SESSION sql_mode = @calcms_sql_mode;

-- 2026-12-18 alle Tabellen auf InnoDB (Transaktionen, Sperren je Zeile, absturzsicher) und utf8mb4 (auch Zeichen
-- ausserhalb der BMP, z. B. Emojis; die Verbindung nutzt schon mysql_enable_utf8mb4). Sortierung
-- utf8mb4_general_ci vergleicht wie bisher utf8mb3_general_ci (keine neuen Konflikte in eindeutigen Schluesseln).
-- Voraussetzung: MariaDB >= 10.2 bzw. MySQL >= 5.7 (Zeilenformat DYNAMIC, Indexschluessel bis 3072 Byte).
-- Jede Anweisung kopiert die Tabelle: vorher Backup (install/backup.sh), bei grossen Tabellen dauert es;
-- waehrenddessen ist die Tabelle gesperrt. InnoDB braucht mehr Platz auf der Platte.
-- Alte Zeilen koennen Nulldaten enthalten ('0000-00-00 ...'). ALTER kopiert die Tabelle und lehnt sie im SQL-Modus
-- NO_ZERO_DATE / NO_ZERO_IN_DATE ab (Standard bei MySQL 5.7/8): beide fuer die Umstellung abschalten, danach den
-- vorigen Modus wieder setzen. Die Werte bleiben unveraendert. Bricht eine Tabelle ab, bleibt sie unveraendert;
-- der ganze Abschnitt kann erneut laufen (umgestellte Tabellen werden nur neu aufgebaut).
SET @calcms_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = TRIM(BOTH ',' FROM REPLACE(REPLACE(CONCAT(',', @@SESSION.sql_mode, ','),
    ',NO_ZERO_IN_DATE,', ','), ',NO_ZERO_DATE,', ','));
ALTER DATABASE CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_audio_recordings ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_categories ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_comments ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_email_changes ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_event_history ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_event_notifications ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_event_takeovers ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_events ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_help_texts ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_images ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_metas ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_password_requests ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_playout ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_project_admins ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_project_series ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_project_studios ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_projects ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_roles ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_series ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_series_dates ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_series_events ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_series_schedule ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_studio_admins ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_studio_timeslot_dates ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_studio_timeslot_schedule ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_studios ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_tags ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_user_day_start ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_user_events ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_user_roles ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_user_selected_events ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_user_series ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_user_sessions ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_user_settings ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_user_stats ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_users ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_work_dates ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
ALTER TABLE calcms_work_schedule ENGINE=InnoDB, CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
SET SESSION sql_mode = @calcms_sql_mode;

-- 2026-12-18 Indizes an die Abfragen angepasst (gemessen mit ca. 100.000 Sendungen): fehlende zusammengesetzte
-- Indizes ergaenzt, ungenutzte und doppelte entfernt. calcms_index entfernt einen Index nur, wenn es ihn gibt
-- (Spalten NULL), und legt ihn nur an, wenn er fehlt: der Abschnitt kann erneut laufen, auch nach einem Abbruch
-- oder bei abweichendem Stand. Braucht das Recht CREATE ROUTINE; in einem Lauf ausfuehren (DELIMITER).
-- Spalten mit Nulldatum als Standardwert (z. B. calcms_user_sessions.expires_at) lassen sich im SQL-Modus
-- NO_ZERO_DATE / NO_ZERO_IN_DATE nicht aendern: wie oben fuer die Umstellung abschalten.
SET @calcms_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = TRIM(BOTH ',' FROM REPLACE(REPLACE(CONCAT(',', @@SESSION.sql_mode, ','),
    ',NO_ZERO_IN_DATE,', ','), ',NO_ZERO_DATE,', ','));
DROP PROCEDURE IF EXISTS calcms_index;
DELIMITER //
CREATE PROCEDURE calcms_index(IN tbl VARCHAR(64), IN idx VARCHAR(64), IN cols VARCHAR(255))
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.statistics
               WHERE table_schema = DATABASE() AND table_name = tbl AND index_name = idx) THEN
        IF cols IS NULL THEN
            SET @calcms_sql = CONCAT('ALTER TABLE `', tbl, '` DROP INDEX `', idx, '`');
            PREPARE calcms_stmt FROM @calcms_sql; EXECUTE calcms_stmt; DEALLOCATE PREPARE calcms_stmt;
        END IF;
    ELSEIF cols IS NOT NULL THEN
        SET @calcms_sql = CONCAT('ALTER TABLE `', tbl, '` ADD KEY `', idx, '` (', cols, ')');
        PREPARE calcms_stmt FROM @calcms_sql; EXECUTE calcms_stmt; DEALLOCATE PREPARE calcms_stmt;
    END IF;
END//
DELIMITER ;

-- Sendungen: Abfragen filtern nach Zeitraum (start/end/start_date), location, series_name (Liste der Reihen),
-- Projekt/Studio ueber calcms_series_events. Einzelindizes auf Ja/Nein-Spalten und nie gefilterte Spalten helfen
-- keiner Abfrage, kosten aber bei jedem Speichern. start ist im Index idx_covering (start, end, id) enthalten.
CALL calcms_index('calcms_events', 'idx_covering', '`start`, `end`, `id`');
CALL calcms_index('calcms_events', 'start', NULL);
CALL calcms_index('calcms_events', 'archived', NULL);
CALL calcms_index('calcms_events', 'draft', NULL);
CALL calcms_index('calcms_events', 'published', NULL);
CALL calcms_index('calcms_events', 'status', NULL);
CALL calcms_index('calcms_events', 'preproduced', NULL);
CALL calcms_index('calcms_events', 'recurrence', NULL);
CALL calcms_index('calcms_events', 'reference', NULL);
CALL calcms_index('calcms_events', 'program', NULL);
CALL calcms_index('calcms_events', 'podcast_url', NULL);
CALL calcms_index('calcms_events', 'media_url', NULL);
CALL calcms_index('calcms_events', 'project', NULL);
CALL calcms_index('calcms_events', 'end_date', NULL);
CALL calcms_index('calcms_events', 'modified_at', NULL);
-- Historie: nur je Sendung (event_id) und als Liste je Projekt/Studio nach Aenderungsdatum gelesen;
-- die von calcms_events kopierten Indizes werden nie genutzt, event_id fehlte (Tabellenscan je Sendung)
CALL calcms_index('calcms_event_history', 'archived', NULL);
CALL calcms_index('calcms_event_history', 'draft', NULL);
CALL calcms_index('calcms_event_history', 'end', NULL);
CALL calcms_index('calcms_event_history', 'end_date', NULL);
CALL calcms_index('calcms_event_history', 'location', NULL);
CALL calcms_index('calcms_event_history', 'media_url', NULL);
CALL calcms_index('calcms_event_history', 'modified_at', NULL);
CALL calcms_index('calcms_event_history', 'podcast_url', NULL);
CALL calcms_index('calcms_event_history', 'preproduced', NULL);
CALL calcms_index('calcms_event_history', 'program', NULL);
CALL calcms_index('calcms_event_history', 'project', NULL);
CALL calcms_index('calcms_event_history', 'project_id', NULL);
CALL calcms_index('calcms_event_history', 'published', NULL);
CALL calcms_index('calcms_event_history', 'recurrence', NULL);
CALL calcms_index('calcms_event_history', 'reference', NULL);
CALL calcms_index('calcms_event_history', 'series_name', NULL);
CALL calcms_index('calcms_event_history', 'start', NULL);
CALL calcms_index('calcms_event_history', 'start_date', NULL);
CALL calcms_index('calcms_event_history', 'status', NULL);
CALL calcms_index('calcms_event_history', 'event_modified', '`event_id`, `modified_at`');
CALL calcms_index('calcms_event_history', 'project_studio_modified', '`project_id`, `studio_id`, `modified_at`');
-- Zuordnung Sendung - Reihe: Sendungen einer Reihe (series_id, auch ohne Projekt/Studio in der Liste der
-- Reihen), Sendungen eines Studios (pse), Reihe einer Sendung (event_id)
CALL calcms_index('calcms_series_events', 'project_id', NULL);
CALL calcms_index('calcms_series_events', 'studio_id', NULL);
CALL calcms_index('calcms_series_events', 'series_id', NULL);
CALL calcms_index('calcms_series_events', 'manual', NULL);
CALL calcms_index('calcms_series_events', 'series', '`series_id`, `project_id`, `studio_id`, `event_id`');
-- Plantermine: je Studio nach Zeitraum (offene Termine, Kalender) und je Reihe
CALL calcms_index('calcms_series_dates', 'project_id', NULL);
CALL calcms_index('calcms_series_dates', 'studio_id', NULL);
CALL calcms_index('calcms_series_dates', 'series_id', NULL);
CALL calcms_index('calcms_series_dates', 'start', NULL);
CALL calcms_index('calcms_series_dates', 'end', NULL);
CALL calcms_index('calcms_series_dates', 'start_date', NULL);
CALL calcms_index('calcms_series_dates', 'end_date', NULL);
CALL calcms_index('calcms_series_dates', 'studio_start', '`project_id`, `studio_id`, `start`');
CALL calcms_index('calcms_series_dates', 'studio_end_date', '`project_id`, `studio_id`, `end_date`');
CALL calcms_index('calcms_series_dates', 'series_start', '`series_id`, `start`');
-- Studiozeiten: Primaerschluessel (project_id, studio_id, start, end) deckt die Abfragen ab
CALL calcms_index('calcms_studio_timeslot_dates', 'project_id', NULL);
CALL calcms_index('calcms_studio_timeslot_dates', 'studio_id', NULL);
CALL calcms_index('calcms_studio_timeslot_dates', 'start', NULL);
CALL calcms_index('calcms_studio_timeslot_dates', 'end', NULL);
CALL calcms_index('calcms_studio_timeslot_dates', 'start_date', NULL);
CALL calcms_index('calcms_studio_timeslot_dates', 'end_date', NULL);
-- Bilder: je Projekt/Studio nach Datum
CALL calcms_index('calcms_images', 'project_id', NULL);
CALL calcms_index('calcms_images', 'studio_id', NULL);
CALL calcms_index('calcms_images', 'studio_created', '`project_id`, `studio_id`, `created_at`');
-- Aufnahmen: active nur zusammen mit event_id gefiltert
CALL calcms_index('calcms_audio_recordings', 'active_index', NULL);
-- doppelte Indizes (gleich dem Primaerschluessel bzw. einem eindeutigen Index oder dessen Anfang)
CALL calcms_index('calcms_user_sessions', 'id_UNIQUE', NULL);
CALL calcms_index('calcms_user_sessions', 'session_id', NULL);
CALL calcms_index('calcms_studios', 'name', NULL);
CALL calcms_index('calcms_project_series', 'project_id', NULL);
CALL calcms_index('calcms_project_studios', 'project_id', NULL);
CALL calcms_index('calcms_roles', 'project_id', NULL);
CALL calcms_index('calcms_user_selected_events', 'user', NULL);
CALL calcms_index('calcms_playout', 'project_id', NULL);

DROP PROCEDURE calcms_index;
SET SESSION sql_mode = @calcms_sql_mode;

-- 2026-12-19 Rollenwechsel: globale Admins sehen und bedienen calcms als anderer Nutzer (users.cgi
-- action=impersonate, beenden mit authAction=end_impersonation). user bleibt der angemeldete Admin,
-- as_user ist das Konto, als das er gerade arbeitet (NULL = kein Rollenwechsel; lib/calcms/auth.pm).
-- expires_at hat ein Nulldatum als Standardwert: NO_ZERO_DATE / NO_ZERO_IN_DATE wie oben fuer die Aenderung abschalten.
SET @calcms_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = TRIM(BOTH ',' FROM REPLACE(REPLACE(CONCAT(',', @@SESSION.sql_mode, ','),
    ',NO_ZERO_IN_DATE,', ','), ',NO_ZERO_DATE,', ','));
ALTER TABLE calcms_user_sessions ADD COLUMN as_user varchar(30) NULL DEFAULT NULL AFTER user;
SET SESSION sql_mode = @calcms_sql_mode;

-- 2026-12-21 Reste des Google-Kalender-Imports entfernt: Kennzeichen "kein Google Import" der Sendungen und das
-- Recht dazu. Erst den neuen Code einspielen, dann diese Migration (der alte Code schreibt die Spalten noch).
-- Alte Zeilen koennen Nulldaten enthalten: NO_ZERO_DATE / NO_ZERO_IN_DATE wie oben fuer die Aenderung abschalten.
SET @calcms_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = TRIM(BOTH ',' FROM REPLACE(REPLACE(CONCAT(',', @@SESSION.sql_mode, ','),
    ',NO_ZERO_IN_DATE,', ','), ',NO_ZERO_DATE,', ','));
ALTER TABLE calcms_events DROP COLUMN disable_event_sync;
ALTER TABLE calcms_event_history DROP COLUMN disable_event_sync;
ALTER TABLE calcms_roles DROP COLUMN update_event_status_disable_event_sync;
SET SESSION sql_mode = @calcms_sql_mode;

-- 2026-12-21 Studios brauchen eine ID (location): Der Kalender filtert die Sendungen danach, ohne ID zeigte er die
-- Sendungen aller Studios. Studios ohne ID bekommen ihren Namen, sonst (Name schon ID eines anderen Studios oder mit
-- Komma, Semikolon, Apostroph) studio-<id>. Sendungen ohne ID bekommen die des Studios, dem sie zugeordnet sind.
-- modified_at bleibt unveraendert; Nulldaten wie oben zulassen.
SET @calcms_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = TRIM(BOTH ',' FROM REPLACE(REPLACE(CONCAT(',', @@SESSION.sql_mode, ','),
    ',NO_ZERO_IN_DATE,', ','), ',NO_ZERO_DATE,', ','));
UPDATE calcms_studios s
    LEFT JOIN (SELECT DISTINCT location FROM calcms_studios) other ON other.location = s.name
    SET s.location = IF(other.location IS NULL AND TRIM(s.name) <> '' AND s.name NOT REGEXP '[,;'']',
            s.name, CONCAT('studio-', s.id)),
        s.modified_at = s.modified_at
    WHERE s.location NOT REGEXP '[^ ,;'']';
UPDATE calcms_events e
    JOIN calcms_series_events se ON se.event_id = e.id
    JOIN calcms_studios s ON s.id = se.studio_id
    SET e.location = s.location, e.modified_at = e.modified_at
    WHERE e.location IS NULL OR e.location NOT REGEXP '[^ ,;'']';
ALTER TABLE calcms_studios ADD CONSTRAINT studio_location_not_empty CHECK (TRIM(location) <> '');
SET SESSION sql_mode = @calcms_sql_mode;

-- 2026-12-21 Sitzungen: Standardwert von expires_at ohne Nulldatum (sonst scheitern spaetere Aenderungen der Tabelle im
-- SQL-Modus NO_ZERO_DATE, Standard bei MySQL 5.7/8). Die Anwendung setzt den Wert immer selbst; ohne Angabe gilt die
-- Sitzung sofort als abgelaufen.
SET @calcms_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = TRIM(BOTH ',' FROM REPLACE(REPLACE(CONCAT(',', @@SESSION.sql_mode, ','),
    ',NO_ZERO_IN_DATE,', ','), ',NO_ZERO_DATE,', ','));
ALTER TABLE calcms_user_sessions MODIFY expires_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP;
SET SESSION sql_mode = @calcms_sql_mode;

-- 2026-12-21 Google-Kalender-Import: reference entfernt (nie geschrieben, vermutlich die Kennung des Google-Termins).
-- Die Werte gehen dabei verloren; vorher ansehen: SELECT id, start, title, reference FROM calcms_events WHERE reference <> '';
SET @calcms_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = TRIM(BOTH ',' FROM REPLACE(REPLACE(CONCAT(',', @@SESSION.sql_mode, ','),
    ',NO_ZERO_IN_DATE,', ','), ',NO_ZERO_DATE,', ','));
ALTER TABLE calcms_events DROP COLUMN reference;
ALTER TABLE calcms_event_history DROP COLUMN reference;
SET SESSION sql_mode = @calcms_sql_mode;

-- 2026-12-22 Sendungen: Index auf series_name um project und location erweitert, damit series_names.cgi die Reihen je
-- Projekt nur aus dem Index zaehlt (vorher eine volle Auswertung der Tabelle je Projekt). Wiederholbar, wie oben.
SET @calcms_sql_mode = @@SESSION.sql_mode;
SET SESSION sql_mode = TRIM(BOTH ',' FROM REPLACE(REPLACE(CONCAT(',', @@SESSION.sql_mode, ','),
    ',NO_ZERO_IN_DATE,', ','), ',NO_ZERO_DATE,', ','));
SET @calcms_sql = IF(EXISTS (SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE()
        AND table_name = 'calcms_events' AND index_name = 'series_project_location'),
    'DO 0', 'ALTER TABLE calcms_events ADD KEY series_project_location (series_name, project, location)');
PREPARE calcms_stmt FROM @calcms_sql; EXECUTE calcms_stmt; DEALLOCATE PREPARE calcms_stmt;
SET @calcms_sql = IF(EXISTS (SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE()
        AND table_name = 'calcms_events' AND index_name = 'series_name'),
    'ALTER TABLE calcms_events DROP INDEX series_name', 'DO 0');
PREPARE calcms_stmt FROM @calcms_sql; EXECUTE calcms_stmt; DEALLOCATE PREPARE calcms_stmt;
SET SESSION sql_mode = @calcms_sql_mode;

-- 2026-12-22 Texte sind immer Markdown: Standardwert fuer neue Sendungen und Sendereihen. Vorhandene Eintraege aendert
-- das nicht, die wandelt tools/convert-to-markdown.pl --write um. Wiederholbar.
ALTER TABLE calcms_events ALTER COLUMN content_format SET DEFAULT 'markdown';
ALTER TABLE calcms_series ALTER COLUMN content_format SET DEFAULT 'markdown';

-- 2026-12-28 Recht "Wiki-Format setzen" entfernt: Texte sind immer Markdown, das Recht wurde nirgends ausgewertet.
-- Wiederholbar.
SET @calcms_sql = IF(EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE()
        AND table_name = 'calcms_roles' AND column_name = 'update_event_field_content_format'),
    'ALTER TABLE calcms_roles DROP COLUMN update_event_field_content_format', 'DO 0');
PREPARE calcms_stmt FROM @calcms_sql; EXECUTE calcms_stmt; DEALLOCATE PREPARE calcms_stmt;

-- 2026-12-28 Sichtbarkeit der Sendungsfelder je Projekt und Studio, unabhaengig von den Rechten. Vorbelegung einmalig
-- beim Anlegen der Spalte: sichtbar ist, was in Sendungen des Studios gefuellt ist. Studios ohne Sendungen behalten
-- den Standardwert fuer neue Studios. Wiederholbar (ein zweiter Lauf aendert nichts).
SET @calcms_new = (SELECT COUNT(*) = 0 FROM information_schema.columns WHERE table_schema = DATABASE()
    AND table_name = 'calcms_project_studios' AND column_name = 'hidden_fields');
SET @calcms_sql = IF(@calcms_new,
    'ALTER TABLE calcms_project_studios ADD COLUMN hidden_fields varchar(200) NOT NULL DEFAULT ''user_title,episode,user_excerpt,topic,podcast_url,archive_url''',
    'DO 0');
PREPARE calcms_stmt FROM @calcms_sql; EXECUTE calcms_stmt; DEALLOCATE PREPARE calcms_stmt;
UPDATE calcms_project_studios ps SET hidden_fields = CONCAT_WS(',',
    IF(EXISTS (SELECT 1 FROM calcms_series_events se, calcms_events e WHERE e.id = se.event_id
        AND se.project_id = ps.project_id AND se.studio_id = ps.studio_id AND e.user_title <> ''), NULL, 'user_title'),
    IF(EXISTS (SELECT 1 FROM calcms_series_events se, calcms_events e WHERE e.id = se.event_id
        AND se.project_id = ps.project_id AND se.studio_id = ps.studio_id AND e.episode > 0), NULL, 'episode'),
    IF(EXISTS (SELECT 1 FROM calcms_series_events se, calcms_events e WHERE e.id = se.event_id
        AND se.project_id = ps.project_id AND se.studio_id = ps.studio_id AND e.excerpt <> ''), NULL, 'excerpt'),
    IF(EXISTS (SELECT 1 FROM calcms_series_events se, calcms_events e WHERE e.id = se.event_id
        AND se.project_id = ps.project_id AND se.studio_id = ps.studio_id AND e.user_excerpt <> ''), NULL, 'user_excerpt'),
    IF(EXISTS (SELECT 1 FROM calcms_series_events se, calcms_events e WHERE e.id = se.event_id
        AND se.project_id = ps.project_id AND se.studio_id = ps.studio_id AND e.topic <> ''), NULL, 'topic'),
    IF(EXISTS (SELECT 1 FROM calcms_series_events se, calcms_events e WHERE e.id = se.event_id
        AND se.project_id = ps.project_id AND se.studio_id = ps.studio_id AND e.image <> ''), NULL, 'image'),
    IF(EXISTS (SELECT 1 FROM calcms_series_events se, calcms_events e WHERE e.id = se.event_id
        AND se.project_id = ps.project_id AND se.studio_id = ps.studio_id AND e.podcast_url <> ''), NULL, 'podcast_url'),
    IF(EXISTS (SELECT 1 FROM calcms_series_events se, calcms_events e WHERE e.id = se.event_id
        AND se.project_id = ps.project_id AND se.studio_id = ps.studio_id AND e.archive_url <> ''), NULL, 'archive_url'))
WHERE @calcms_new AND EXISTS (SELECT 1 FROM calcms_series_events se, calcms_events e WHERE e.id = se.event_id
        AND se.project_id = ps.project_id AND se.studio_id = ps.studio_id);
