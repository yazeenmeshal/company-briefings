FROM node:20-alpine
RUN apk add --no-cache ffmpeg espeak-ng
WORKDIR /app
COPY . .
ENV PORT=3000 DATA_DIR=/app/data
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["node", "server.js"]
