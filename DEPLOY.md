# Deploy Worka Remote di DiDocker dengan Cloudflare Tunnel

Relay, dashboard, Nginx internal, dan `cloudflared` berjalan di Docker Compose.
Tidak perlu membuka inbound port di server, memasang Nginx di host, atau
menerbitkan sertifikat TLS di container. `cloudflared` membuat koneksi keluar
ke Cloudflare; Cloudflare menangani HTTPS publik lalu meneruskan request ke
Nginx dalam stack. WebSocket agent dan viewer juga melewati tunnel.

Secara default tidak ada port host yang dipublikasikan, sehingga tidak bentrok
dengan aplikasi lain di server. Jika perlu mempublikasikan Nginx ke host, gunakan
override `dashboard/compose.ports.yaml`; variabel `HTTP_PORT` dan `HTTPS_PORT`
menentukan port host, sedangkan port internal Nginx tetap `80` dan `443`.

## Hostname dan tunnel Cloudflare

Di Cloudflare Zero Trust, buat **Cloudflare Tunnel** bertipe remotely-managed,
lalu salin token tunnel. Tambahkan dua Public Hostname pada tunnel yang sama:

| Public hostname | Service |
| --- | --- |
| `remote.perusahaan.com` | `http://nginx:80` |
| `dashboard.perusahaan.com` | `http://nginx:80` |

Keduanya harus memakai service yang sama karena Nginx memilih relay atau dashboard
berdasarkan hostname. Jangan arahkan hostname langsung ke container relay atau
dashboard. Aktifkan WebSockets pada pengaturan Network tunnel Cloudflare. Browser
dan agent menggunakan hostname `remote`; operator menggunakan hostname `dashboard`.

## Deploy stack

Di DiDocker, buat application/stack Compose dari repository ini memakai
`dashboard/compose.yaml`. Compose file memakai build context relatif ke repository
checkout. Bila DiDocker menyalin Compose ke direktori terpisah atau tidak
menyediakan seluruh repository sebagai build context, set dua environment
tambahan berikut ke path absolut yang sesuai di server:

```dotenv
WORKA_BUILD_CONTEXT=/path/DiDocker/ke/workaremote
WORKA_DASHBOARD_CONTEXT=/path/DiDocker/ke/workaremote/dashboard
```

Nginx juga memerlukan bind mount `dashboard/nginx.conf`; pastikan checkout
repository tersedia di lokasi yang sama pada host Docker.

Isi environment variables stack berikut. Jangan masukkan tanda kutip tambahan:

```dotenv
WORKA_PUBLIC_URL=https://remote.perusahaan.com
WORKA_PANEL_KEY=nilai_acak_panjang_untuk_API
WORKA_ENROLL=nilai_acak_berbeda_untuk_enrollment
DASHBOARD_USER=operator
DASHBOARD_PASSWORD=password_dashboard_unik
CLOUDFLARE_TUNNEL_TOKEN=token_dari_Cloudflare_Zero_Trust
```

Buat dua secret acak terpisah dengan `openssl rand -hex 32` sebelum mengisi
`WORKA_PANEL_KEY` dan `WORKA_ENROLL`. `WORKA_PANEL_KEY` yang sama dipasang di
backend central panel. Gunakan `WORKA_ENROLL` untuk enroll agent baru. Tandai
semua environment tersebut sebagai secret/protected variables di DiDocker jika
fitur itu tersedia.

Deploy stack. Pastikan service `relay`, `dashboard`, `nginx`, dan `cloudflared`
berstatus running. Dashboard mengakses relay dengan nama service internal
`relay`; jangan set alamat tersebut ke `localhost`. Nginx internal merutekan
`remote.perusahaan.com` ke relay dan `dashboard.perusahaan.com` ke dashboard.

Untuk menambahkan port Nginx ke host, set misalnya `HTTP_PORT=18080` dan
`HTTPS_PORT=18443` sebagai environment variables lalu deploy Compose dengan kedua
file:

```bash
docker compose -f compose.yaml -f compose.ports.yaml up -d
```

Mapping menjadi `18080:80` dan `18443:443`. Tanpa override tersebut tidak ada
port host yang dibuka; Cloudflare Tunnel tetap mengakses Nginx melalui network
internal Compose.

## Verifikasi

1. Dari luar server, buka `https://remote.perusahaan.com/api/v1/health`; respons
   harus berisi `"ok":true`.
2. Buka `https://dashboard.perusahaan.com`, login, dan pastikan agent online
   terlihat.
3. Klik **Remote**. Viewer harus terbuka di tab baru pada hostname `remote` dan
   WebSocket viewer tersambung.
4. Uji agent dari jaringan lain. Atur URL relay agent ke
   `wss://remote.perusahaan.com/ws/agent` dan enrollment token ke nilai
   `WORKA_ENROLL`.
5. Untuk central panel, backend mengirim request API ke
   `https://remote.perusahaan.com` memakai Bearer `WORKA_PANEL_KEY`.

## Batas Cloudflare dan troubleshooting

- Dashboard ini menggunakan HTTP Basic Auth tambahan. Jika memakai Cloudflare
  Access, buat Access application untuk `dashboard.perusahaan.com`; jangan
  menerapkan interstitial login Access pada hostname relay karena agent memakai
  WebSocket langsung.
- Browser viewer, endpoint panel, dan enrollment agent tersedia melalui hostname
  `remote`; batasi aksesnya dengan kebijakan Cloudflare yang kompatibel dengan
  WebSocket dan agent. Jangan aktifkan cache untuk endpoint API atau WebSocket.
- Untuk koneksi remote interaktif, periksa batas durasi koneksi WebSocket dan
  kebijakan proxy Cloudflare pada plan/account yang digunakan. Tunnel mendukung
  WebSocket, tetapi tetap bergantung pada batas layanan Cloudflare.
- Jika hostname gagal, periksa public-hostname mapping, tunnel token, dan log
  `cloudflared`. Jika daftar agent gagal, periksa `WORKA_PANEL_KEY`. Jika viewer
  gagal tersambung, pastikan agent dapat membuat koneksi keluar ke
  `remote.perusahaan.com` dan WebSockets aktif di tunnel.

## Data dan pembaruan

Named volume `relay-state` menyimpan registrasi dan secret agent. Pastikan volume
ini dipertahankan saat redeploy; jangan menjalankan `docker compose down -v`.
Backup volume melalui mekanisme backup DiDocker. Simpan juga salinan environment
secrets di password manager yang dapat dipulihkan. Saat memindahkan relay lama,
pulihkan state relay dan gunakan token enrollment sebelumnya agar agent tidak
perlu didaftarkan ulang.
