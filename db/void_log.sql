-- Table structure for void_log
DROP TABLE IF EXISTS `void_log`;
CREATE TABLE `void_log` (
  `id_void` int NOT NULL AUTO_INCREMENT,
  `id_transaksi` int DEFAULT NULL,
  `id_barang` int DEFAULT NULL,
  `id_kasir` int NOT NULL,
  `id_otorisator` int NOT NULL,
  `alasan` text,
  `supervisor_pin` varchar(255) NOT NULL,
  `nominal_batal` decimal(15,2) NOT NULL DEFAULT '0.00',
  `timestamp` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id_void`),
  KEY `idx_void_transaksi` (`id_transaksi`),
  KEY `idx_void_barang` (`id_barang`),
  KEY `fk_void_kasir` (`id_kasir`),
  KEY `fk_void_otorisator` (`id_otorisator`),
  CONSTRAINT `fk_void_transaksi` FOREIGN KEY (`id_transaksi`) REFERENCES `transaksi` (`id_transaksi`) ON DELETE SET NULL,
  CONSTRAINT `fk_void_barang` FOREIGN KEY (`id_barang`) REFERENCES `barang` (`id_barang`) ON DELETE SET NULL,
  CONSTRAINT `fk_void_kasir` FOREIGN KEY (`id_kasir`) REFERENCES `pengguna` (`id_pengguna`),
  CONSTRAINT `fk_void_otorisator` FOREIGN KEY (`id_otorisator`) REFERENCES `pengguna` (`id_pengguna`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
