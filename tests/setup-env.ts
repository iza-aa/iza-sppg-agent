// Environment untuk tes. Nilai di sini di-set sebelum .env developer dibaca, dan
// dotenv tidak menimpa variabel yang sudah ada, jadi tes selalu memakai nilai ini.
// ID Telegram asli tidak boleh tertulis di repo: ini nilai dummy.
process.env.PRIMARY_SUPER_ADMIN_ID ??= "100000001";
