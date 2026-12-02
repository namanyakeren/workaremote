# Deploy Worka Remote di DiDocker dengan Cloudflare Tunnel Existing

Relay dan dashboard dijalankan sebagai container Docker. `cloudflared` tetap
menggunakan instalasi bare-metal Anda; Compose tidak mengunduh atau menjalankan
container Cloudflare, Nginx, maupun Certbot. Setiap aplikasi memiliki port host
sendiri yang dapat dikustom. Arahkan masing-masing subdomain dari dashboard
Cloudflare ke port aplikasi terkait.

| Public hostname | Service pada host | Fungsi |
| --- | --- | --- |
| `remote.perusahaan.com` | `http://127.0.0.1:18081` | Agent, viewer, API central panel |
| `dashboard.perusahaan.com` | `http://127.0.0.1:18082` | Dashboard operator |

## 1. Siapkan Cloudflare Tunnel di host

Di Cloudflare Zero Trust, gunakan tunnel existing dan tambahkan dua Public
Hostname pada tunnel itu. Set Service ke alamat host di tabel di atas. Jika
`cloudflared` berjalan sebagai service bare-metal, `127.0.0.1` menunjuk ke host
yang sama. Aktifkan WebSockets untuk tunnel. Tidak perlu menambahkan token Tunnel
ke Compose atau `.env`.

## 2. Konfigurasi aplikasi

Di DiDocker, deploy `dashboard/compose.yaml` dari checkout repository ini.
Compose membutuhkan root repository sebagai build context relay dan direktori
`dashboard/` untuk build dashboard. Jika DiDocker memindahkan file Compose, isi
path absolut berikut sesuai letak checkout di host:

```dotenv
WORKA_BUILD_CONTEXT=/path/DiDocker/ke/workaremote
WORKA_DASHBOARD_CONTEXT=/path/DiDocker/ke/workaremote/dashboard
```

Set environment variables berikut di DiDocker:

```dotenv
WORKA_PUBLIC_URL=https://remote.perusahaan.com
WORKA_PANEL_KEY=nilai_acak_panjang_untuk_API
WORKA_ENROLL=nilai_acak_berbeda_untuk_enrollment
DASHBOARD_USER=operator
DASHBOARD_PASSWORD=password_dashboard_unik
RELAY_PORT=18081
DASHBOARD_PORT=18082
```

Buat API key dan token enrollment secara terpisah dengan `openssl rand -hex 32`.
Gunakan `WORKA_PANEL_KEY` yang sama di backend central panel dan `WORKA_ENROLL`
untuk enrollment agent. `WORKA_PUBLIC_URL` harus memakai subdomain relay `remote`,
bukan subdomain dashboard. Tandai kredensial sebagai protected/secret variables
di DiDocker bila tersedia.

Port default hanya bind ke `127.0.0.1` pada host agar aplikasi lain tidak
terbentur dan layanan tidak terekspos langsung ke jaringan. Atur `RELAY_PORT`
dan `DASHBOARD_PORT` ke port host unik yang tersedia. Jika `cloudflared` berada
di container terpisah, `127.0.0.1` menunjuk ke container tersebut, bukan Docker
host. Dalam keadaan itu, bind port ke interface host yang dapat dijangkau
container dan arahkan service Tunnel ke alamat host tersebut; batasi akses port
itu dengan firewall.

## 3. Deploy dan verifikasi

Deploy stack dan pastikan service `relay` serta `dashboard` running. Kemudian:

1. Buka `https://remote.perusahaan.com/api/v1/health`; respons harus berisi
   `"ok":true`.
2. Buka `https://dashboard.perusahaan.com`, login, dan pastikan agent online
   terlihat.
3. Klik **Remote**. Viewer terbuka di tab baru pada subdomain `remote`.
4. Pastikan WebSockets aktif. Agent terhubung ke
   `wss://remote.perusahaan.com/ws/agent` dan browser viewer tersambung melalui
   subdomain yang sama.
5. Central panel memanggil API `https://remote.perusahaan.com` memakai Bearer
   `WORKA_PANEL_KEY`.

## Akses dan data

Dashboard memakai HTTP Basic Auth. Cloudflare Access dapat ditambahkan pada
subdomain dashboard. Jangan menambahkan halaman interstitial Access pada hostname
relay kecuali agent dan viewer dikonfigurasi untuk melewatinya; handshake
WebSocket agent memerlukan akses langsung. Jangan cache endpoint API atau
WebSocket.

Named volume `relay-state` menyimpan registrasi dan secret agent. Pertahankan
volume itu saat redeploy dan backup melalui DiDocker. Jangan menjalankan
`docker compose down -v` kecuali ingin menghapus data. Untuk migrasi relay lama,
pulihkan state dan gunakan token enrollment sebelumnya agar agent tidak perlu
didaftarkan ulang.
