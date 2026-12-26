# Tools for the nightly backup on the NUC. Not part of either website.
# Holds no passwords: those are read at run time from /etc/dk-backup on the NUC.
FROM postgres:17-alpine
RUN apk add --no-cache python3 py3-psycopg2 gnupg ca-certificates
COPY backup.py drive.py common.py /app/
ENTRYPOINT ["python3", "-u", "/app/backup.py"]
