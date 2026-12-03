const { Client, GatewayIntentBits: I } = require('discord.js');
const { joinVoiceChannel, createAudioPlayer, createAudioResource,
        AudioPlayerStatus, VoiceConnectionStatus } = require('@discordjs/voice');
const { spawn } = require('child_process');

const client = new Client({ intents: [I.Guilds, I.GuildMessages, I.MessageContent, I.GuildVoiceStates, I.GuildMembers] });
const servers = new Map();
const afkUsers = new Map();

const STAY_VC_ID = process.env.STAY_VC_ID;
const STAY_GUILD_ID = process.env.STAY_GUILD_ID;

function playNext(id, textChannel) {
  const s = servers.get(id);
  if (!s) return;
  s.proc?.kill();
  const query = s.queue.shift();
  if (!query) {
    s.queue.push("lofi hip hop radio chill");
    return playNext(id, textChannel);
  }
  const target = query.startsWith('http') ? query : `ytsearch1:${query}`;
  console.log("Playing:", query);

  // === INI YANG DIGANTI ===
  s.proc = spawn('yt-dlp', [
    '--js-runtimes', 'node:deno',
    '--no-playlist',
    '--no-check-certificates',
    '--extractor-args', 'youtube:player_client=android,ios,web',
    '--extractor-args', 'youtube:player_skip=webpage,configs',
    '--retries', '3',
    '--fragment-retries', '3',
    '--no-warnings',
    '-f', 'bestaudio/best',
    '-o', '-', '--', target
  ], { stdio: ['ignore', 'pipe', 'inherit'] });

  let started = false;

  s.proc.stdout.on('data', () => { started = true; });

  // Kalau yt-dlp gagal, langsung skip ke lagu berikutnya
  s.proc.on('close', (code) => {
    if (!started && s.nowPlaying === query) {
      console.log(`Gagal muter: ${query}, skip ke berikutnya...`);
      setTimeout(() => playNext(id, textChannel), 1000);
    }
  });

  s.proc.on('error', (e) => {
    console.log("yt-dlp error:", e.message);
    setTimeout(() => playNext(id, textChannel), 1000);
  });

  const resource = createAudioResource(s.proc.stdout);
  s.player.play(resource);
  s.nowPlaying = query;
  if (textChannel) textChannel.send(`🎵 Now Playing: **${query}**`).catch(()=>{});
}

async function joinStayVC() {
  try {
    const guild = await client.guilds.fetch(STAY_GUILD_ID);
    const channel = await guild.channels.fetch(STAY_VC_ID);
    let s = servers.get(guild.id);
    if (!s) {
      const connection = joinVoiceChannel({ channelId: channel.id, guildId: guild.id,
        adapterCreator: guild.voiceAdapterCreator, selfDeaf: false, selfMute: false });
      const player = createAudioPlayer();
      connection.subscribe(player);
      s = { connection, player, queue: [], nowPlaying: null };
      servers.set(guild.id, s);
      player.on(AudioPlayerStatus.Idle, () => playNext(guild.id));
      player.on('error', (e) => {
        console.error("Player error:", e.message);
        playNext(guild.id);
      });
      connection.on(VoiceConnectionStatus.Disconnected, async () => {
        console.log("Bot ke-disconnect! Join lagi 3 detik...");
        await new Promise(r => setTimeout(r, 3000));
        try { connection.rejoin(); } catch { joinStayVC(); }
      });
    }
    console.log(`Stay di VC: ${channel.name}`);
    if (s.player.state.status === AudioPlayerStatus.Idle) {
      s.queue.push("lofi hip hop radio chill");
      playNext(guild.id);
    }
  } catch(e) { console.log("Join error:", e.message); }
}

client.on('messageCreate', (m) => {
  if (m.author.bot || !m.guild) return;

  // --- AFK: kalo yang AFK chat lagi, AFK hilang ---
  if (afkUsers.has(m.author.id)) {
    afkUsers.delete(m.author.id);
    m.channel.send(`👋 Welcome back ${m.author}! AFK lu udah gue hapus.`).catch(()=>{});
  }
  // --- AFK: kalo ada yang ngetag orang AFK ---
  for (const user of m.mentions.users.values()) {
    if (afkUsers.has(user.id)) {
      const data = afkUsers.get(user.id);
      m.channel.send(`⚠️ ${user} lagi AFK nih: **${data.reason}**`).catch(()=>{});
    }
  }

  const [cmd, ...args] = m.content.trim().split(/\s+/);
  let s = servers.get(m.guild.id);

  // ===== AFK =====
  if (cmd === 'd!afk') {
    const reason = args.join(' ') || 'AFK';
    afkUsers.set(m.author.id, { reason, time: Date.now() });
    return m.reply(`💤 Lu sekarang AFK: **${reason}**\nKalo ada yang tag lu, gue kasih tau.`);
  }
  if (cmd === 'd!afklist') {
    if (afkUsers.size === 0) return m.reply('Gak ada yang AFK.');
    let text = '**Yang Lagi AFK:**\n';
    for (const [id, data] of afkUsers) text += `- <@${id}> : ${data.reason}\n`;
    return m.channel.send(text);
  }

  // ===== MUSIK =====
  if (cmd === 'd!join') { joinStayVC(); return m.reply('✅ Gue bakal stay di VC 7 hari, gak bakal keluar!'); }

  if (cmd === 'd!play') {
    const vc = m.member.voice.channel;
    if (!vc) return m.reply('Masuk voice channel dulu.');
    if (!args.length) return m.reply('Contoh: d!play judul lagu');
    if (!s) {
      const connection = joinVoiceChannel({ channelId: vc.id, guildId: m.guild.id, adapterCreator: m.guild.voiceAdapterCreator });
      const player = createAudioPlayer();
      connection.subscribe(player);
      s = { connection, player, queue: [], nowPlaying: null };
      servers.set(m.guild.id, s);
      player.on(AudioPlayerStatus.Idle, () => playNext(m.guild.id, m.channel));
      player.on('error', (e) => {
        console.error(e.message);
        playNext(m.guild.id, m.channel);
      });
    }
    const query = args.join(' ');
    s.queue.push(query);
    if (s.player.state.status === AudioPlayerStatus.Idle) playNext(m.guild.id, m.channel);
    else m.reply(`➕ Masuk antrean: **${query}**`);
  }

  if (cmd === 'd!skip' && s) {
    s.player.stop();
    m.reply('⏭️ Di-skip!');
  }

  if (cmd === 'd!pause' && s) { s.player.pause(); m.reply('⏸️ Di-pause!'); }
  if (cmd === 'd!resume' && s) { s.player.unpause(); m.reply('▶️ Lanjut lagi!'); }

  if (cmd === 'd!queue') {
    if (!s || s.queue.length === 0) return m.reply('Antrean kosong, lagi muter lofi biar stay.');
    let text = `**Now Playing:** ${s.nowPlaying || '-'}\n**Queue:**\n`;
    s.queue.slice(0, 10).forEach((q, i) => text += `${i+1}. ${q}\n`);
    m.reply(text);
  }

  if (cmd === 'd!nowplaying' || cmd === 'd!np') {
    if (!s || !s.nowPlaying) return m.reply('Gak ada lagu yang muter.');
    m.reply(`🎵 Lagi muter: **${s.nowPlaying}**`);
  }

  if (cmd === 'd!stop' && s) {
    s.queue.length = 0;
    s.proc?.kill();
    s.player.stop();
    setTimeout(() => {
      if (servers.has(m.guild.id)) {
        s.queue.push("lofi hip hop radio chill");
        playNext(m.guild.id, m.channel);
      }
    }, 1000);
    m.reply('⏹️ Musik berhenti, balik ke mode stay lofi!');
  }

  if (cmd === 'd!leave' && s) {
    servers.delete(m.guild.id);
    s.proc?.kill();
    s.player.stop();
    s.connection.destroy();
    m.reply('👋 Oke gue cabut dari VC!');
  }

  if (cmd === 'd!help') {
    m.reply(`**🎵 MUSIK:**\nd!play <lagu/link> - muter lagu\nd!skip - skip\nd!pause / d!resume\nd!queue - liat antrean\nd!nowplaying - lagu sekarang\nd!stop - berhentiin musik, tetep stay\nd!leave - cabut dari VC\nd!join - balik stay 7 hari\n\n**💤 AFK:**\nd!afk <alasan> - jadi AFK\nd!afklist - liat siapa yang AFK`);
  }
});

client.once('clientReady', async () => {
  console.log(`Online: ${client.user.tag}`);
  await joinStayVC();
});
client.login(process.env.TOKEN);
