# Coolify build for one section of the site (timesheets or jobs), served by nginx.
# Coolify passes these as build arguments (tick "Available at Buildtime" on each):
#   SITE_SECTION      timesheets | jobs
#   TIMESHEETS_URL    https://timesheets.dkevent.co.uk
#   JOBS_URL          https://jobs.dkevent.co.uk
#   GOOGLE_CLIENT_ID  jobs only, optional (public, not a secret)
#   GOOGLE_PLACES_KEY jobs only, optional (browser key, locked to jobs.dkevent.co.uk)
#   DATA_KEY          optional: the NUC database's public key. The site then uses /data on
#                     its own address instead of Supabase (docs/nuc-data.md)
#   DATA_URL          optional: where DATA_KEY's data lives instead (a practice standby)
#   STANDBY_SWITCH    optional: 1 = show which side is in charge (docs/standby.md)
#   TRIAL             optional: 1 = show a "Trial copy" label
FROM node:22-alpine AS build
WORKDIR /app
COPY . .
ARG SITE_SECTION
ARG TIMESHEETS_URL
ARG JOBS_URL
ARG GOOGLE_CLIENT_ID
ARG GOOGLE_PLACES_KEY
ARG DATA_KEY
ARG DATA_URL
ARG STANDBY_SWITCH
ARG TRIAL
RUN node scripts/build.mjs "$SITE_SECTION"

FROM nginx:1.27-alpine
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY nginx/data.conf /etc/nginx/snippets/data.conf
ARG DATA_KEY
ARG DATA_URL
RUN if [ -n "$DATA_URL" ]; then sed -i "s#//axiqpqjquywvzymmzwgr.supabase.co#//${DATA_URL#*//}#g" /etc/nginx/snippets/security-headers.conf; \
    elif [ -n "$DATA_KEY" ]; then mkdir -p /etc/nginx/optional && cp /etc/nginx/snippets/data.conf /etc/nginx/optional/; fi
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
