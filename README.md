# CoE Codeline — สายรหัสวิศวะคอม

พี่รหัสเขียนคำใบ้ 3 ข้อถึงน้องรหัส น้องเห็นคำใบ้ตามเวลา และรู้ว่าพี่คือใครหลังจบกิจกรรมรับน้อง

| | เวลา (Asia/Bangkok) |
|---|---|
| คำใบ้ I | 20 พ.ย. 2569 09:00 |
| คำใบ้ II | 28 พ.ย. 2569 09:00 |
| คำใบ้ III | 5 ธ.ค. 2569 09:00 |
| เฉลยพี่รหัส | `SENIOR_REVEAL_AT` ใน `.env` (ค่าเริ่ม 5 ธ.ค. 18:00) |

- `apps/api` — Bun + Elysia + Postgres (`Bun.SQL`, ไม่มี ORM) ตารางสร้างเองตอน start
- `apps/web` — Next.js, เรียก `/api/*` ผ่าน rewrite ไป `http://api:3001`
- ข้อความคำใบ้ที่ยังไม่ถึงเวลา และตัวตนพี่รหัส ไม่ถูกส่งออกจากเซิร์ฟเวอร์ก่อนเวลา
- คำใบ้ที่เปิดแล้วแก้ไม่ได้ (API ตอบ 409)
- คำใบ้แต่ละข้อเป็นข้อความหรือรูปก็ได้ รูปเก็บใน Cloudflare R2 (bucket private) ตั้ง `S3_*` ใน `.env` — API ตรวจสิทธิ์/เวลาเปิดก่อน redirect ไป presigned URL อายุ 5 นาที ไม่ตั้ง = ปิดอัปโหลดรูป

## Deploy (home server)

```sh
cp .env.example .env          # ใส่ SESSION_SECRET, POSTGRES_PASSWORD, CLOUDFLARE_TUNNEL_TOKEN
docker compose up -d --build
```

Cloudflare Zero Trust → Tunnels → Public Hostname → Service `http://web:3000`

## สุ่มสายรหัส

ใส่รายชื่อใน `data/seniors.csv` และ `data/juniors.csv` (บรรทัดละ `รหัส,ชื่อ` ชื่อไม่ใส่ก็ได้ บรรทัดหัวตารางถูกข้าม)

พี่รหัสใส่คอลัมน์ที่ 3 = รับน้องได้สูงสุดกี่คน (`รหัส,ชื่อ,3`) ไม่ใส่ = 1 น้อง 1 คน = คำใบ้ 1 ชุด (3 ข้อ) เช่น รับแค่ 1 คน → `1`, รับได้มากกว่า 1 คน → `3`

```sh
docker compose exec api bun src/pair.ts /data/seniors.csv /data/juniors.csv
```

น้องกระจายให้พี่แบบสุ่มเท่าๆ กันทีละรอบ (ทุกคนได้ 1 ก่อน แล้วค่อยเพิ่มให้คนที่รับได้หลายคน) ไม่เกินจำนวนที่รับได้ ถ้าน้องมากกว่าที่พี่รับได้รวมกัน สคริปต์จะไม่ยอมทำ ถ้ามีคู่อยู่แล้วสคริปต์จะไม่ยอมทำ — `--force` สุ่มใหม่ **และลบคำใบ้ทั้งหมด**

### ยังไม่มีรายชื่อน้อง: จองช่องไว้ก่อน

ใส่จำนวนน้องแทนไฟล์ juniors พี่ login เขียนคำใบ้ให้ "น้องคนที่ N" ได้ทันที

```sh
docker compose exec api bun src/pair.ts /data/seniors.csv 70
```

ได้รายชื่อแล้ว สุ่มน้องลงช่องที่จองไว้ คำใบ้ที่เขียนไว้ตามไปด้วย ไม่ถูกลบ

```sh
docker compose exec api bun src/pair.ts --assign /data/juniors.csv
```

น้องมากกว่าช่องที่จองไว้ สคริปต์จะไม่ยอมทำ น้องน้อยกว่า ทิ้งช่องเกินทีละช่อง: ไม่แตะช่องสุดท้ายของพี่คนไหนถ้ายังเลือกได้ → ทิ้งช่องว่างก่อนช่องที่เขียนคำใบ้แล้ว → ทิ้งจากพี่ที่มีหลายช่องที่สุดก่อน (คำใบ้ในช่องที่ถูกทิ้งหายไปด้วย) ถ้าน้องน้อยกว่าจำนวนพี่ บางคนจะไม่มีน้อง และ login ไม่ได้

## เปลี่ยนเวลาเฉลยพี่รหัส

แก้ `SENIOR_REVEAL_AT` ใน `.env` แล้ว `docker compose up -d api`

## Backup

`scripts/backup.sh` (ตั้ง cron วันละครั้ง) → `backups/*.sql.gz` เก็บ 14 วัน

## Dev

```sh
docker run -d --name codeline-pg -e POSTGRES_USER=codeline -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=codeline -p 5433:5432 postgres:17-alpine
# optional: MinIO แทน R2 สำหรับคำใบ้รูป → ใน .env ตั้ง S3_ENDPOINT=http://localhost:9100 S3_BUCKET=codeline S3_ACCESS_KEY_ID=codeline S3_SECRET_ACCESS_KEY=codeline-dev
docker run -d --name codeline-s3 -p 127.0.0.1:9100:9000 -e MINIO_ROOT_USER=codeline -e MINIO_ROOT_PASSWORD=codeline-dev --entrypoint sh minio/minio -c 'mkdir -p /data/codeline && minio server /data'
cp .env.example .env && bun install
bun run dev:api   # :3001
bun run dev:web   # :3000
bun run test
```
