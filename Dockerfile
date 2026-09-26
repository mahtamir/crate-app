# Runs the built app on Hugging Face Spaces (Docker SDK).
FROM node:22-slim

WORKDIR /app

COPY package.json ./
RUN npm install

COPY . .
RUN npm run build

# Hugging Face Spaces (Docker SDK) expects the app to listen on port 7860.
ENV NODE_ENV=production
ENV PORT=7860
EXPOSE 7860

RUN mkdir -p /app/data

CMD ["node", "dist/server.cjs"]
