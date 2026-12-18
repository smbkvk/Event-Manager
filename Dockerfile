FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund && npx prisma generate
COPY . .
RUN npm run build
ENV NODE_ENV=production PORT=3001 DATABASE_URL=file:/app/data/app.db
EXPOSE 3001
CMD ["sh", "-c", "npx prisma db push --skip-generate && npm start"]
