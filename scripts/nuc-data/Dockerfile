# Loads a verified backup into the NUC's own database and checks it.
# Uses the backup tool's code to open the backup. Holds no passwords.
FROM postgres:17-alpine
RUN apk add --no-cache python3 py3-psycopg2 gnupg
COPY backup.py drive.py common.py load.py /app/
ENTRYPOINT ["python3", "-u", "/app/load.py"]
