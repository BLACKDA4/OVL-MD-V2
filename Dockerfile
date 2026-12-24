FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y \
    ffmpeg \
    git \
    python3 \
    python3-pip \
    && rm -rf /var/lib/apt/lists/*

# yt-dlp remplace l'ancienne API YouTube (you-tube-dl-psi.vercel.app) hors service
RUN pip3 install --no-cache-dir yt-dlp

RUN git clone https://github.com/BLACKDA4/OVL-MD-V2.git /ovl_bot

WORKDIR /ovl_bot

RUN npm install

EXPOSE 8000

CMD ["npm", "start"]
