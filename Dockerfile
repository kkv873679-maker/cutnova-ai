FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-pip \
    python3-pil \
    python3-numpy \
    fonts-dejavu-core \
    fonts-noto-core \
    && pip3 install --no-cache-dir --break-system-packages google-genai \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .

ENV NODE_ENV=production
ENV PORT=4600

EXPOSE 4600
CMD ["node", "server.js"]
