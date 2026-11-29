const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason
} = require('@whiskeysockets/baileys');

const pino = require('pino');
const qrcode = require('qrcode-terminal');
const readline = require('readline');
const settings = require('./settings');
const { loadPlugins, handleMessage } = require('./lib/handler');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const ask = (question) => new Promise(resolve => rl.question(question, resolve));

let reconnecting = false;
let loginMethod;
let phoneNumber;

async function chooseLogin() {
  console.log('\n╭──────────────────────────────╮');
  console.log('│        AFRIZALXD V2          │');
  console.log('╰──────────────────────────────╯');
  console.log('[1] Login Pairing Code');
  console.log('[2] Login QR Code');

  const choice = (await ask('\nPilih metode login [1/2]: ')).trim();
  if (choice === '1') {
    loginMethod = 'pairing';
    phoneNumber = (await ask('Nomor WhatsApp (contoh 6281234567890): '))
      .replace(/\D/g, '');
    if (!phoneNumber || !phoneNumber.startsWith('62')) {
      throw new Error('Masukkan nomor Indonesia dengan kode negara 62.');
    }
  } else if (choice === '2') {
    loginMethod = 'qr';
  } else {
    throw new Error('Pilihan tidak valid. Jalankan ulang npm start.');
  }
}

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState(settings.sessionDir);
  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: ['AFRIZALXD', 'Chrome', '1.0.0'],
    markOnlineOnConnect: false,
    syncFullHistory: false
  });

  sock.ev.on('creds.update', saveCreds);

  let pairingRequested = false;

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr && loginMethod === 'qr' && !state.creds.registered) {
      console.log('\nScan QR berikut melalui WhatsApp > Perangkat tertaut > Tautkan perangkat:\n');
      qrcode.generate(qr, { small: true });
    }

    if (
      loginMethod === 'pairing' &&
      connection === 'connecting' &&
      !state.creds.registered &&
      !pairingRequested
    ) {
      pairingRequested = true;
      try {
        await new Promise(resolve => setTimeout(resolve, 1500));
        const code = await sock.requestPairingCode(phoneNumber);
        console.log('\n================================');
        console.log(' AFRIZALXD - PAIRING CODE');
        console.log('================================');
        console.log('Kode:', code);
        console.log('WhatsApp > Perangkat tertaut > Tautkan dengan nomor telepon');
        console.log('================================\n');
      } catch (error) {
        pairingRequested = false;
        console.error('Gagal meminta pairing code:', error.message);
      }
    }

    if (connection === 'open') {
      console.log('\n[AFRIZALXD] WhatsApp berhasil terhubung.');
      if (settings.printOnlineLog) console.log('[AFRIZALXD] Bot siap menerima perintah.');
      if (!rl.closed) rl.close();
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      console.log('[AFRIZALXD] Koneksi terputus. Status:', statusCode || 'tidak diketahui');

      if (shouldReconnect && !reconnecting) {
        reconnecting = true;
        setTimeout(async () => {
          reconnecting = false;
          try {
            await startBot();
          } catch (error) {
            console.error('Gagal menyambungkan ulang:', error);
          }
        }, 3000);
      } else if (!shouldReconnect) {
        console.log('Session logout. Hapus folder session lalu jalankan ulang untuk login kembali.');
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const message of messages) {
      try {
        await handleMessage(sock, message, settings);
      } catch (error) {
        console.error('[PLUGIN ERROR]', error);
      }
    }
  });

  return sock;
}

(async () => {
  try {
    await loadPlugins();
    const { state } = await useMultiFileAuthState(settings.sessionDir);

    if (state.creds.registered) {
      loginMethod = 'saved';
      console.log('[AFRIZALXD] Session ditemukan. Menghubungkan...');
    } else {
      await chooseLogin();
    }

    await startBot();
  } catch (error) {
    console.error('[AFRIZALXD] Error:', error.message);
    if (!rl.closed) rl.close();
    process.exitCode = 1;
  }
})();
