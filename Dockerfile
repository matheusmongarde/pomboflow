FROM node:24-slim AS monta
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4280 PASTA_DADOS=/dados
COPY --from=monta --chown=node:node /app /app
RUN mkdir /dados && chown node:node /dados
USER node
VOLUME /dados
EXPOSE 4280 2525
CMD ["node", "server/index.mjs"]
