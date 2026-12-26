import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, mkdtemp, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env as processEnv } from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const version = '1.14.1';
const signalUrl = 'http://127.0.0.1:7880/';
const archiveName = `livekit_${version}_windows_amd64.zip`;
const githubUrl = `https://github.com/livekit/livekit/releases/download/v${version}/${archiveName}`;
const run = promisify(execFile);

async function localStatus() {
  try {
    const response = await fetch(signalUrl, { signal: AbortSignal.timeout(1500) });
    return response.ok && (await response.text()).trim() === 'OK' ? 'livekit' : 'occupied';
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return 'stopped';
    throw error;
  }
}

async function installServer(cache, executable) {
  const releaseResponse = await fetch(`https://api.github.com/repos/livekit/livekit/releases/tags/v${version}`, {
    headers: { 'User-Agent': 'Octopus-livekit-dev' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!releaseResponse.ok) throw new Error(`GitHub respondió HTTP ${releaseResponse.status}.`);
  const { assets } = await releaseResponse.json();
  const asset = assets.find(({ name }) => name === archiveName);
  if (asset?.browser_download_url !== githubUrl || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) {
    throw new Error('El archivo oficial de LiveKit no tiene un checksum válido.');
  }

  const download = await fetch(githubUrl, { signal: AbortSignal.timeout(90_000) });
  if (!download.ok) throw new Error(`La descarga de LiveKit respondió HTTP ${download.status}.`);
  const bytes = Buffer.from(await download.arrayBuffer());
  if (`sha256:${createHash('sha256').update(bytes).digest('hex')}` !== asset.digest) {
    throw new Error('El SHA-256 del archivo de LiveKit no coincide.');
  }
  await mkdir(cache, { recursive: true });
  const staging = await mkdtemp(join(cache, 'install-'));
  const archive = join(staging, archiveName);
  await writeFile(archive, bytes);
  // Use the Windows extractor and relative paths. GNU tar can interpret C: as
  // a remote archive host, even when the argument was passed without a shell.
  const tar = join(processEnv.SystemRoot, 'System32', 'tar.exe');
  await run(tar, ['-xf', archiveName], { cwd: staging, windowsHide: true, timeout: 30_000 });
  await rename(join(staging, 'livekit-server.exe'), executable);
}

export async function startLiveKitLocal() {
  const status = await localStatus();
  if (status === 'livekit') return;
  if (status === 'occupied') throw new Error('Otro servicio ya usa el puerto 7880.');

  const cache = join(processEnv.LOCALAPPDATA, 'Octopus', `livekit-${version}`);
  const executable = join(cache, 'livekit-server.exe');
  try {
    await access(executable);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await installServer(cache, executable);
  }

  const serverProcess = spawn(executable, ['--dev', '--bind', '127.0.0.1'], {
    detached: true, stdio: 'ignore', windowsHide: true,
  });
  await new Promise((resolve, reject) => {
    serverProcess.once('spawn', resolve);
    serverProcess.once('error', reject);
  });
  serverProcess.unref();
  for (let attempt = 0; attempt < 20; attempt++) {
    if (await localStatus() === 'livekit') return;
    if (serverProcess.exitCode !== null) break;
    await delay(250);
  }
  throw new Error('LiveKit no pudo iniciar en 127.0.0.1:7880.');
}
