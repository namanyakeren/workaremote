FROM node:22-bookworm-slim
WORKDIR /app
COPY index.html main.mjs server.mjs ./
USER node
EXPOSE 3000
CMD ["node", "main.mjs"]
