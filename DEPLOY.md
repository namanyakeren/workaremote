# Panduan Deploy Worka Remote

Contoh ini memakai satu host Debian/Ubuntu dengan systemd. Relay berjalan sebagai
layanan `worka-relay` pada `127.0.0.1:8080`. Dashboard berjalan di Docker Compose
pada `127.0.0.1:3000`. Nginx menyediakan dua alamat publik:

| Alamat contoh | Pemakai |
| --- | --- |
| `https://remote.perusahaan.com` | Agent, browser viewer, backend central panel, dan container dashboard |
| `https://dashboard.perusahaan.com` | Operator dashboard |

Ganti kedua hostname di seluruh contoh. Arahkan DNS ke server dan buka port TCP
80 dan 443. Pastikan Docker Engine dan plugin Docker Compose tersedia untuk akun
deploy. Jalankan perintah dari root checkout kecuali dinyatakan lain.

## 1. Build dan jalankan relay

Pasang Rust melalui rustup untuk akun build. Checkout ini memin Rust 1.77.1.

```bash
sudo apt-get update
sudo apt-get install -y build-essential nginx certbot curl openssl
cargo build --locked --release -p worka-server
sudo install -m 0755 target/release/worka-server /usr/local/bin/worka-server
sudo useradd --system --no-create-home --shell /usr/sbin/nologin worka-relay
sudo install -d -m 0750 /etc/worka
```

`useradd` hanya diperlukan pada pemasangan pertama. Buat dua nilai acak untuk
`WORKA_PANEL_KEY` dan `WORKA_ENROLL` dengan menjalankan `openssl rand -hex 32`
dua kali. Buat `/etc/worka/relay.env` milik root dengan mode `0600`:

```dotenv
WORKA_LISTEN=127.0.0.1:8080
WORKA_PUBLIC_URL=https://remote.perusahaan.com
WORKA_STATE=/var/lib/worka-relay/worka-state.json
WORKA_PANEL_KEY=GANTI_DENGAN_KUNCI_API_ACAK
WORKA_ENROLL=GANTI_DENGAN_TOKEN_ENROLL_ACAK
```

Gunakan kunci API yang sama pada relay, dashboard, dan backend central panel.
Token enroll dipakai untuk memasang agent. Saat memindahkan relay yang sudah
berjalan, pertahankan token enroll dan file state lama agar identitas agent tetap
terdaftar. Letakkan state lama di path baru dengan pemilik `worka-relay`.

Buat `/etc/systemd/system/worka-relay.service`:

```ini
[Unit]
Description=Worka Remote relay
After=network.target

[Service]
User=worka-relay
EnvironmentFile=/etc/worka/relay.env
StateDirectory=worka-relay
StateDirectoryMode=0700
UMask=0077
ExecStart=/usr/local/bin/worka-server
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now worka-relay
curl -fsS http://127.0.0.1:8080/api/v1/health
```

## 2. Siapkan HTTPS dan reverse proxy

Buat direktori `sudo install -d -m 0755 /var/www/worka-acme`, lalu tempatkan blok
berikut di `/etc/nginx/conf.d/worka.conf`. Untuk server yang sudah punya virtual
host dengan hostname tersebut, gabungkan pengaturannya ke virtual host terkait.

```nginx
server {
    listen 80;
    server_name remote.perusahaan.com dashboard.perusahaan.com;
    location ^~ /.well-known/acme-challenge/ { root /var/www/worka-acme; }
    location / { return 301 https://$host$request_uri; }
}
```

```bash
sudo nginx -t && sudo systemctl enable --now nginx && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/worka-acme \
  --cert-name worka-remote -d remote.perusahaan.com -d dashboard.perusahaan.com
```

Tambahkan blok berikut ke file Nginx yang sama:

```nginx
map $http_upgrade $worka_connection_upgrade {
    default upgrade;
    '' close;
}

server {
    listen 443 ssl;
    server_name remote.perusahaan.com;
    ssl_certificate /etc/letsencrypt/live/worka-remote/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/worka-remote/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $worka_connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 3600s;
        proxy_buffering off;
    }

    location = /ws/viewer {
        access_log off; # URL upgrade berisi token sesi.
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $worka_connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 3600s;
        proxy_buffering off;
    }
}

server {
    listen 443 ssl;
    server_name dashboard.perusahaan.com;
    ssl_certificate /etc/letsencrypt/live/worka-remote/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/worka-remote/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
curl -fsS https://remote.perusahaan.com/api/v1/health
```

Buat `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx` agar Nginx memuat
sertifikat baru setelah Certbot memperbaruinya:

```sh
#!/bin/sh
set -e
nginx -t
systemctl reload nginx
```

```bash
sudo chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx
sudo systemctl enable --now certbot.timer
sudo certbot renew --dry-run
```

## 3. Jalankan dashboard Docker

```bash
cd dashboard
test -e .env || install -m 0600 .env.example .env
```

Isi `dashboard/.env` dengan nilai deployment:

```dotenv
WORKA_RELAY_URL=https://remote.perusahaan.com
WORKA_PANEL_KEY=GANTI_DENGAN_KUNCI_API_RELAY_YANG_SAMA
DASHBOARD_USER=operator
DASHBOARD_PASSWORD=GANTI_DENGAN_PASSWORD_DASHBOARD_UNIK
DASHBOARD_PORT=3000
```

`WORKA_RELAY_URL` harus bisa diakses dari container. `127.0.0.1` di dalam
container menunjuk ke container itu sendiri. `WORKA_PUBLIC_URL` di relay adalah
alamat viewer yang harus bisa dibuka browser. Jika mengubah `DASHBOARD_PORT`,
sesuaikan juga port di konfigurasi Nginx. Dashboard memakai HTTP Basic Auth dan
memiliki akses ke semua agent pada relay tersebut.

```bash
docker compose config --quiet
docker compose up -d --build
docker compose ps
```

## 4. Verifikasi akses

1. Buka `https://dashboard.perusahaan.com` dan login dengan kredensial dashboard.
2. Pastikan satu agent tampil **Online**. Untuk agent baru, enroll menggunakan URL
   relay publik dan `WORKA_ENROLL`; lihat [pemasangan agent](README.md#memasang-agent).
3. Klik **Remote**. Viewer terbuka di tab baru pada domain relay. Terima sesi di
   mesin tujuan atau masukkan password unattended, lalu uji tampilan dan input.
4. Untuk central panel, gunakan URL relay dan kunci API yang sama di backend panel.
   Lihat [integrasi central panel](README.md#integrasi-central-panel).

| Gejala | Cek |
| --- | --- |
| Nginx `502` saat membuka dashboard | `docker compose ps` dan `docker compose logs --tail=100 dashboard` dari folder `dashboard/`. |
| Dashboard tampil, tetapi daftar perangkat gagal | Cek URL relay dari jaringan Docker, sertifikat TLS, dan kecocokan `WORKA_PANEL_KEY`. |
| Viewer tidak bisa tersambung | Cek `WORKA_PUBLIC_URL`, penerusan WebSocket untuk `/ws/agent` dan `/ws/viewer`, dan `sudo journalctl -u worka-relay -n 100`. |

## Update dan backup

Sebelum update, backup `/etc/worka/relay.env` dan
`/var/lib/worka-relay/worka-state.json` di lokasi yang aksesnya terbatas. Setelah
mengambil versi baru, ulangi build dan pemasangan binary, kemudian jalankan
`sudo systemctl restart worka-relay`. Untuk dashboard, jalankan kembali
`docker compose up -d --build` dari folder `dashboard/` tanpa menimpa `.env`.
Restart relay memutus sesi remote yang sedang berjalan.
