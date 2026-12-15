# Production image for Study Groups. Build: docker build -t myapp .
FROM node:22-slim

ENV NODE_ENV=production
WORKDIR /app

# Dependencies first, so a code change does not reinstall them. Dev dependencies
# (PGlite, used only by the tests) stay out of the image.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY migrations ./migrations
COPY mcp-server ./mcp-server
COPY scripts ./scripts

# Render sets PORT; 3000 is the local default.
ENV PORT=3000
EXPOSE 3000

# Never run as root inside the container.
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
