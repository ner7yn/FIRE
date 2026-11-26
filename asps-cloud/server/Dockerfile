FROM node:22-alpine
WORKDIR /app
COPY server/package*.json ./
RUN npm install --omit=dev
COPY server/src ./src
COPY database/migrations ./database/migrations
ENV MIGRATIONS_DIR=/app/database/migrations
EXPOSE 8080
CMD ["npm","start"]
