# Daily Postgres backup job for Railway (run it as a separate service with a
# Cron Schedule). Same major version as the database: pg_dump refuses to dump
# a server newer than itself.
FROM postgres:18-alpine

RUN apk add --no-cache aws-cli openssl curl tzdata

COPY backup.sh /backup.sh
RUN chmod +x /backup.sh

# The postgres image's entrypoint would start a server: bypass it.
ENTRYPOINT []
CMD ["/backup.sh"]
