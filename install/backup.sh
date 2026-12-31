#/bin/sh
# Zeitstempel im Dateinamen in der Zeitzone der Anwendung (config.cgi), nicht in der des Systems
CONFIG="${CALCMS_CONFIG:-$(dirname "$0")/../website/agenda/config/config.cgi}"
TIME_ZONE=$(awk '$1 == "time_zone" {print $2; exit}' "$CONFIG")
[ -n "$TIME_ZONE" ] || { echo "date.time_zone fehlt in $CONFIG" >&2; exit 1; }
DATE=$(TZ="$TIME_ZONE" date +%Y-%m-%d_%H-%M-%S)
mysqldump -u calcms_admin -p'taes9Cho' calcms_test > backup-$DATE.sql
