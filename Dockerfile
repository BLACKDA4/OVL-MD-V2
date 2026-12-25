FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y \
    ffmpeg \
    git \
    python3 \
    curl \
    && rm -rf /var/lib/apt/lists/*

# yt-dlp remplace l'ancienne API YouTube (you-tube-dl-psi.vercel.app) hors service
# Binaire officiel + python3 (evite pip3 et l'erreur PEP 668 sur Debian Bookworm)
RUN curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp" -o /usr/local/bin/yt-dlp \
    && chmod a+rx /usr/local/bin/yt-dlp \
    && yt-dlp --version

RUN git clone https://github.com/BLACKDA4/OVL-MD-V2.git /ovl_bot

WORKDIR /ovl_bot

RUN npm install

EXPOSE 8000

CMD ["npm", "start"]
