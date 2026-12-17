FROM node:20-bookworm-slim

ENV NODE_ENV=production

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    clamav \
    clamav-freshclam \
    fonts-dejavu-core \
    python3 \
    python3-pip \
  && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci --omit=dev

COPY requirements.txt ./
RUN python3 -m pip install --break-system-packages --no-cache-dir -r requirements.txt

COPY . .
RUN freshclam --stdout || true

EXPOSE 3000

CMD ["sh", "-c", "freshclam --stdout || echo 'ClamAV signature update failed; continuing with the bundled database if available.'; exec npm start"]
