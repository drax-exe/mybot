FROM node:20
RUN apt-get update && apt-get install -y python3 ffmpeg pipx
RUN pipx install yt-dlp
ENV PATH="/root/.local/bin:$PATH"
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
CMD ["node", "index.js"]
