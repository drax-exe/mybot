const { Client, GatewayIntentBits: I } = require('discord.js');
const { Shoukaku, Connectors } = require('shoukaku');

const client = new Client({ intents: [I.Guilds, I.GuildMessages, I.MessageContent, I.GuildVoiceStates, I.GuildMembers] });
const servers = new Map();
const afkUsers = new Map();

const STAY_VC_ID = process.env.STAY_VC_ID;
const STAY_GUILD_ID = process.env.STAY_GUILD_ID;

// ===== LAVALINK =====
const shoukaku = new Shoukaku(new Connectors.DiscordJS(client), [{
  name: 'draxx-node',
  url: `${process.env.LAVALINK_HOST}:${process.env.LAVALINK_PORT || 443}`,
  auth: process.env.LAVALINK_PASSWORD || 'draxx123',
  secure: process.env.LAVALINK_SECURE === 'true'
}]);
shoukaku.on('ready', (name) => console.log(`Lavalink ${name} connected!`));
shoukaku.on('error', (_, e) => console.log("Lavalink error:", e.message));

async function playNext(id, textChannel) {
  const s = servers.get(id);
  if (!s) return;
  const query = s.queue.shift();
  if (!query) {
    s.queue.push("lofi hip hop radio chill");
    return playNext(id, textChannel);
  }
  try {
    const node = shoukaku.getNode();
    if (!node) {
      console.log("Lavalink belum connect, retry 3 detik...");
      s.queue.unshift(query);
      setTimeout(() => playNext(id, textChannel), 3000);
      return;
    }
    const isLink = query.startsWith('http');
    const searchQuery = isLink ? query : `ytsearch:${query}`;
    console.log("Playing via Lavalink:", query);

    const result = await node.rest.resolve(searchQuery);
    if (!result || !result.data?.length) {
      console.log(`Gak ketemu: ${query}, skip...`);
      return playNext(id, textChannel);
    }

    // Kalau playlist 【entity-Spotify¦canonical_name=Spotify】 / YouTube, masukin semua ke queue
    if (result.loadType === 'playlist' && result.data.length > 1) {
      const first = result.data[0];
      for (let i = 1; i < result.data.length; i++) {
        s.queue.push(result.data[i].info.title + " - " + result.data[i].info.author);
      }
      if (textChannel) textChannel.send(`📃 Playlist ke-load: **${result.playlistInfo?.name || 'Playlist'}** (${result.data.length} lagu)`).catch(()=>{});
      await s.player.playTrack({ track: first.encoded });
      s.nowPlaying = first.info.title;
      if (textChannel) textChannel.send(`🎵 Now Playing: **${first.info.title}** - ${first.info.author}`).catch(()=>{});
      return;
    }

    const track = result.data[0];
    await s.player.playTrack({ track: track.encoded });
    s.nowPlaying = track.info.title;
    if (textChannel) textChannel.send(`🎵 Now Playing: **${track.info.title}** - ${track.info.author}`).catch(()=>{});
  } catch (e) {
    console.log("Play error:", e.message);
    setTimeout(() => playNext(id, textChannel), 1000);
  }
}

async function getOrCreateServer(guildId, channelId, textChannel) {
  let s = servers.get(guildId);
  if (s) return s;
  const player = await shoukaku.joinVoiceChannel({
    guildId: guildId,
    channelId: channelId,
    shardId: 0,
    deaf: false,
    mute: false
  });
  s = { player, queue: [], nowPlaying: null, textChannel: textChannel || null };
  servers.set(guildId, s);

  player.on('end', () => playNext(guildId, s.textChannel || textChannel));
  player.on('exception', (e) => {
    console.log("Player exception:", e);
    playNext(guildId, s.textChannel || textChannel);
  });
  player.on('closed', async () => {
    console.log("Bot ke-disconnect! Join lagi 3 detik...");
    await new Promise(r => setTimeout(r, 3000));
    // Coba join lagi ke VC yang sama
    try {
      const guild = await client.guilds.fetch(guildId);
      const ch = await guild.channels.fetch(channelId);
      if (ch) joinStayVC();
    } catch {}
  });
  return s;
}

async function joinStayVC() {
  try {
    const guild = await client.guilds.fetch(STAY_GUILD_ID);
    const channel = await guild.channels.fetch(STAY_VC_ID);
    const s = await getOrCreateServer(guild.id, channel.id);
    console.log(`Stay di VC: ${channel.name}`);
    if (!s.nowPlaying && s.queue.length === 0) {
      s.queue.push("lofi hip hop radio chill");
      playNext(guild.id);
    }
  } catch(e) { console.log("Join error:", e.message); }
}

client.on('messageCreate', async (m) => {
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
      s = await getOrCreateServer(m.guild.id, vc.id, m.channel);
      s.textChannel = m.channel;
    } else {
      s.textChannel = m.channel;
      // Kalau bot belum di VC yang sama, pindah
      try { await s.player.moveVoiceChannel(vc.id); } catch {}
    }
    const query = args.join(' ');
    s.queue.push(query);
    if (!s.nowPlaying) playNext(m.guild.id, m.channel);
    else m.reply(`➕ Masuk antrean: **${query}**`);
  }

  if (cmd === 'd!skip' && s) {
    s.player.stopTrack();
    m.reply('⏭️ Di-skip!');
  }

  if (cmd === 'd!pause' && s) { s.player.setPaused(true); m.reply('⏸️ Di-pause!'); }
  if (cmd === 'd!resume' && s) { s.player.setPaused(false); m.reply('▶️ Lanjut lagi!'); }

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
    s.player.stopTrack();
    s.nowPlaying = null;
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
    s.player.stopTrack();
    try { await shoukaku.leaveVoiceChannel(m.guild.id); } catch {}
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
