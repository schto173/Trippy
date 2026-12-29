FROM node:22-slim
ENV NODE_ENV=production NODE_NO_WARNINGS=1 DATA_DIR=/data PORT=3000
WORKDIR /app
# unpacks the voice models
RUN apt-get update && apt-get install -y --no-install-recommends bzip2 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY db.js ai.js weather.js images.js routes.js staylinks.js locate.js recipes.js workout.js voice.js voice-worker.js aiapi.js family.js login.js mailer.js calendars.js homeai.js homeserver.js server.js ./
COPY public ./public
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3000/manifest.webmanifest').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
