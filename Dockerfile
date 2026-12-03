FROM node:20

RUN apt-get update && apt-get install -y python3 python3-pip ffmpeg curl unzip pipx
RUN pipx install yt-dlp
RUN curl -fsSL https://deno.land/install.sh | sh
ENV PATH="/root/.local/bin:/root/.deno/bin:$PATH"

WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
CMD ["node", "index.js"]
