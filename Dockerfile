FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HTTPS_PORT=3443
ENV ENABLE_MDNS=false
ENV ENABLE_HTTPS=true

ARG INSTALL_YTDLP=false
RUN if [ "$INSTALL_YTDLP" = "true" ]; then \
      apk add --no-cache ffmpeg python3 py3-pip && \
      pip install --no-cache-dir --break-system-packages yt-dlp; \
    fi

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .
RUN mkdir -p /app/data /app/songs

EXPOSE 3000 3443

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
