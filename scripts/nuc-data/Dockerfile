# Loads a verified backup into the NUC's own database and checks it (load.py),
# and keeps the standby in step with it (standby.py).
# Uses the backup tool's code to open the backup. Holds no passwords.
FROM postgres:17-alpine
RUN apk add --no-cache python3 py3-psycopg2 gnupg ca-certificates
COPY backup.py drive.py common.py load.py standby.py switch.sql /app/
ENTRYPOINT ["python3", "-u", "/app/load.py"]
