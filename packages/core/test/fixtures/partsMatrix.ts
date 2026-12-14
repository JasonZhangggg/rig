// A wide spread of real parts, written the way Windows reports them, for tests
// that check Rig's views and manual lookups hold up beyond the demo PCs.
// Board names are WMI's Win32_BaseBoard Manufacturer and Product (MSI adds its
// MS-xxxx code in brackets); graphics names are Win32_VideoController's Name.

export type Form = "atx" | "matx" | "itx" | "eatx";

/** Retail boards: maker as Windows writes it, product, and the board's real size. */
export const boardsMatrix: { manufacturer: string; product: string; form: Form }[] = [
  // ATX
  { manufacturer: "ASUSTeK COMPUTER INC.", product: "ROG STRIX B650-A GAMING WIFI", form: "atx" },
  { manufacturer: "ASUSTeK COMPUTER INC.", product: "TUF GAMING X670E-PLUS WIFI", form: "atx" },
  { manufacturer: "ASUSTeK COMPUTER INC.", product: "PRIME Z790-P WIFI", form: "atx" },
  { manufacturer: "ASUSTeK COMPUTER INC.", product: "ROG STRIX Z790-E GAMING WIFI", form: "atx" },
  { manufacturer: "Micro-Star International Co., Ltd.", product: "MAG B650 TOMAHAWK WIFI (MS-7D75)", form: "atx" },
  { manufacturer: "Micro-Star International Co., Ltd.", product: "PRO Z790-A WIFI (MS-7E07)", form: "atx" },
  { manufacturer: "Micro-Star International Co., Ltd.", product: "MAG X870 TOMAHAWK WIFI (MS-7E51)", form: "atx" },
  { manufacturer: "Micro-Star International Co., Ltd.", product: "MPG B550 GAMING PLUS (MS-7C56)", form: "atx" },
  { manufacturer: "Gigabyte Technology Co., Ltd.", product: "B650 AORUS ELITE AX", form: "atx" },
  { manufacturer: "Gigabyte Technology Co., Ltd.", product: "X870E AORUS MASTER", form: "atx" },
  { manufacturer: "Gigabyte Technology Co., Ltd.", product: "Z790 AORUS ELITE AX", form: "atx" },
  { manufacturer: "Gigabyte Technology Co., Ltd.", product: "B550 AORUS ELITE V2", form: "atx" },
  { manufacturer: "ASRock", product: "B650 Pro RS", form: "atx" },
  { manufacturer: "ASRock", product: "Z790 Steel Legend WiFi", form: "atx" },
  { manufacturer: "NZXT", product: "N7 B650E", form: "atx" },
  { manufacturer: "BIOSTAR Group", product: "B650MT-E PRO", form: "matx" },
  // Micro-ATX
  { manufacturer: "ASUSTeK COMPUTER INC.", product: "PRIME B650M-A AX II", form: "matx" },
  { manufacturer: "ASUSTeK COMPUTER INC.", product: "TUF GAMING B650M-PLUS WIFI", form: "matx" },
  { manufacturer: "Micro-Star International Co., Ltd.", product: "MAG B650M MORTAR WIFI (MS-7D76)", form: "matx" },
  { manufacturer: "Micro-Star International Co., Ltd.", product: "PRO B650M-P (MS-7E27)", form: "matx" },
  { manufacturer: "Gigabyte Technology Co., Ltd.", product: "B650M AORUS ELITE AX", form: "matx" },
  { manufacturer: "Gigabyte Technology Co., Ltd.", product: "B760M DS3H AX", form: "matx" },
  { manufacturer: "ASRock", product: "B650M Pro RS WiFi", form: "matx" },
  { manufacturer: "ASRock", product: "A620M-HDV/M.2+", form: "matx" },
  { manufacturer: "ASRock", product: "B550M Pro4", form: "matx" },
  // Mini-ITX
  { manufacturer: "ASUSTeK COMPUTER INC.", product: "ROG STRIX B650E-I GAMING WIFI", form: "itx" },
  { manufacturer: "ASUSTeK COMPUTER INC.", product: "ROG STRIX X870-I GAMING WIFI", form: "itx" },
  { manufacturer: "Micro-Star International Co., Ltd.", product: "MPG B650I EDGE WIFI (MS-7D73)", form: "itx" },
  { manufacturer: "Micro-Star International Co., Ltd.", product: "MPG Z790I EDGE WIFI (MS-7D29)", form: "itx" },
  { manufacturer: "Gigabyte Technology Co., Ltd.", product: "B650I AORUS ULTRA", form: "itx" },
  { manufacturer: "Gigabyte Technology Co., Ltd.", product: "B550I AORUS PRO AX", form: "itx" },
  { manufacturer: "ASRock", product: "B650I Lightning WiFi", form: "itx" },
  { manufacturer: "ASRock", product: "B550M-ITX/ac", form: "itx" },
  { manufacturer: "ASRock", product: "Z790I Lightning WiFi", form: "itx" },
];

/** Graphics as Windows names them, with the PCI subsystem maker where a card maker made it. */
export const gpusMatrix: { name: string; vendor: "nvidia" | "amd" | "intel"; subsysVendor?: string; integrated?: boolean }[] = [
  { name: "NVIDIA GeForce RTX 5090", vendor: "nvidia", subsysVendor: "1043" },
  { name: "NVIDIA GeForce RTX 5080", vendor: "nvidia", subsysVendor: "1462" },
  { name: "NVIDIA GeForce RTX 5070 Ti", vendor: "nvidia", subsysVendor: "1458" },
  { name: "NVIDIA GeForce RTX 5070", vendor: "nvidia", subsysVendor: "10de" },
  { name: "NVIDIA GeForce RTX 5060 Ti", vendor: "nvidia", subsysVendor: "19da" },
  { name: "NVIDIA GeForce RTX 4090", vendor: "nvidia", subsysVendor: "1043" },
  { name: "NVIDIA GeForce RTX 4080 SUPER", vendor: "nvidia", subsysVendor: "1462" },
  { name: "NVIDIA GeForce RTX 4070 Ti SUPER", vendor: "nvidia", subsysVendor: "1458" },
  { name: "NVIDIA GeForce RTX 4070 SUPER", vendor: "nvidia", subsysVendor: "1043" },
  { name: "NVIDIA GeForce RTX 4070", vendor: "nvidia", subsysVendor: "1569" },
  { name: "NVIDIA GeForce RTX 4060 Ti", vendor: "nvidia", subsysVendor: "3842" },
  { name: "NVIDIA GeForce RTX 4060", vendor: "nvidia", subsysVendor: "1462" },
  { name: "NVIDIA GeForce RTX 3090", vendor: "nvidia", subsysVendor: "3842" },
  { name: "NVIDIA GeForce RTX 3080", vendor: "nvidia", subsysVendor: "1043" },
  { name: "NVIDIA GeForce RTX 3070", vendor: "nvidia", subsysVendor: "10de" },
  { name: "NVIDIA GeForce RTX 3060 Ti", vendor: "nvidia", subsysVendor: "1462" },
  { name: "NVIDIA GeForce RTX 3060", vendor: "nvidia", subsysVendor: "1458" },
  { name: "NVIDIA GeForce RTX 2080 SUPER", vendor: "nvidia", subsysVendor: "3842" },
  { name: "NVIDIA GeForce RTX 2060", vendor: "nvidia", subsysVendor: "1462" },
  { name: "NVIDIA GeForce GTX 1660 SUPER", vendor: "nvidia", subsysVendor: "1458" },
  { name: "NVIDIA GeForce GTX 1080 Ti", vendor: "nvidia", subsysVendor: "10de" },
  { name: "NVIDIA GeForce GTX 1650", vendor: "nvidia", subsysVendor: "1043" },
  { name: "NVIDIA RTX A4000", vendor: "nvidia", subsysVendor: "10de" },
  { name: "AMD Radeon RX 9070 XT", vendor: "amd", subsysVendor: "1da2" },
  { name: "AMD Radeon RX 9070", vendor: "amd", subsysVendor: "148c" },
  { name: "AMD Radeon RX 7900 XTX", vendor: "amd", subsysVendor: "1002" },
  { name: "AMD Radeon RX 7800 XT", vendor: "amd", subsysVendor: "1da2" },
  { name: "AMD Radeon RX 7600", vendor: "amd", subsysVendor: "1458" },
  { name: "AMD Radeon RX 6700 XT", vendor: "amd", subsysVendor: "1da2" },
  { name: "AMD Radeon RX 6600", vendor: "amd", subsysVendor: "1462" },
  { name: "AMD Radeon RX 5700 XT", vendor: "amd", subsysVendor: "1da2" },
  { name: "Radeon RX 580 Series", vendor: "amd", subsysVendor: "1da2" },
  { name: "Intel(R) Arc(TM) B580 Graphics", vendor: "intel", subsysVendor: "8086" },
  { name: "Intel(R) Arc(TM) A770 Graphics", vendor: "intel", subsysVendor: "8086" },
  { name: "Intel(R) Arc(TM) A750 Graphics", vendor: "intel", subsysVendor: "8086" },
];

/** A desktop's own graphics, which is all some desktops have. */
export const integratedMatrix: { name: string; vendor: "amd" | "intel"; cpu: string }[] = [
  { name: "AMD Radeon(TM) Graphics", vendor: "amd", cpu: "AMD Ryzen 7 7700X 8-Core Processor" },
  { name: "AMD Radeon(TM) 780M Graphics", vendor: "amd", cpu: "AMD Ryzen 7 8700G w/ Radeon 780M Graphics" },
  { name: "AMD Radeon 760M Graphics", vendor: "amd", cpu: "AMD Ryzen 5 8600G w/ Radeon 760M Graphics" },
  { name: "Intel(R) UHD Graphics 770", vendor: "intel", cpu: "13th Gen Intel(R) Core(TM) i5-13400" },
  { name: "Intel(R) Graphics", vendor: "intel", cpu: "Intel(R) Core(TM) Ultra 5 245K" },
];

/** Processors as Windows names them, and the socket each fits. */
export const cpusMatrix: { name: string; socket?: string }[] = [
  { name: "AMD Ryzen 7 9800X3D 8-Core Processor", socket: "AM5" },
  { name: "AMD Ryzen 9 9950X 16-Core Processor", socket: "AM5" },
  { name: "AMD Ryzen 7 7800X3D 8-Core Processor", socket: "AM5" },
  { name: "AMD Ryzen 5 7600X 6-Core Processor", socket: "AM5" },
  { name: "AMD Ryzen 7 8700G w/ Radeon 780M Graphics", socket: "AM5" },
  { name: "AMD Ryzen 7 5800X3D 8-Core Processor", socket: "AM4" },
  { name: "AMD Ryzen 5 5600X 6-Core Processor", socket: "AM4" },
  { name: "AMD Ryzen 5 3600 6-Core Processor", socket: "AM4" },
  { name: "13th Gen Intel(R) Core(TM) i7-13700K", socket: "LGA1700" },
  { name: "Intel(R) Core(TM) i9-14900K", socket: "LGA1700" },
  { name: "12th Gen Intel(R) Core(TM) i5-12400F", socket: "LGA1700" },
  { name: "Intel(R) Core(TM) i5-14600KF", socket: "LGA1700" },
  { name: "Intel(R) Core(TM) Ultra 9 285K", socket: "LGA1851" },
  { name: "Intel(R) Core(TM) Ultra 5 245K", socket: "LGA1851" },
  { name: "Intel(R) Core(TM) i7-10700K CPU @ 3.80GHz", socket: "LGA1200" },
  { name: "Intel(R) Core(TM) i5-9600K CPU @ 3.70GHz", socket: "LGA1151" },
  { name: "Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz", socket: "LGA1151" },
  { name: "Intel(R) Core(TM) i7-6700K CPU @ 4.00GHz", socket: "LGA1151" },
  { name: "Intel(R) Core(TM) i7-4790K CPU @ 4.00GHz", socket: "LGA1150" },
  { name: "Intel(R) Core(TM) i7-3770 CPU @ 3.40GHz", socket: "LGA1155" },
  { name: "Intel(R) Core(TM) i7-5820K CPU @ 3.30GHz", socket: "LGA2011-3" },
  { name: "Intel(R) Core(TM) i9-10900X CPU @ 3.70GHz", socket: "LGA2066" },
  { name: "Intel(R) Core(TM) i9-10900K CPU @ 3.70GHz", socket: "LGA1200" },
  { name: "11th Gen Intel(R) Core(TM) i5-11400F @ 2.60GHz", socket: "LGA1200" },
  { name: "AMD Ryzen 5 1600 Six-Core Processor", socket: "AM4" },
  { name: "AMD FX(tm)-8350 Eight-Core Processor", socket: "AM3+" },
  // Soldered to the board, as in a mini PC: no socket, whatever the board's name says.
  { name: "13th Gen Intel(R) Core(TM) i7-13700H" },
  { name: "AMD Ryzen 7 7840HS w/ Radeon 780M Graphics" },
  { name: "AMD Ryzen Threadripper 7960X 24-Cores" },
];

/** Prebuilt desktops: firmware names the board with a code, and the PC's own model is what the maker's manual covers. */
export const prebuiltMatrix: { manufacturer: string; model: string; boardMaker: string; boardProduct: string }[] = [
  { manufacturer: "Dell Inc.", model: "XPS 8960", boardMaker: "Dell Inc.", boardProduct: "0K3CM7" },
  { manufacturer: "HP", model: "OMEN 45L Gaming Desktop GT22-2xxx", boardMaker: "HP", boardProduct: "8C2C" },
  { manufacturer: "LENOVO", model: "90UU00FNUS", boardMaker: "LENOVO", boardProduct: "3758" },
];

/** Laptops: maker and model as Windows writes them. */
export const laptopsMatrix: { manufacturer: string; model: string; cpu: string; gpus: { name: string; vendor: "nvidia" | "amd" | "intel"; integrated: boolean }[] }[] = [
  { manufacturer: "Dell Inc.", model: "XPS 15 9530", cpu: "13th Gen Intel(R) Core(TM) i7-13700H", gpus: [{ name: "Intel(R) Iris(R) Xe Graphics", vendor: "intel", integrated: true }, { name: "NVIDIA GeForce RTX 4050 Laptop GPU", vendor: "nvidia", integrated: false }] },
  { manufacturer: "LENOVO", model: "82WK", cpu: "13th Gen Intel(R) Core(TM) i7-13700HX", gpus: [{ name: "Intel(R) UHD Graphics", vendor: "intel", integrated: true }, { name: "NVIDIA GeForce RTX 4070 Laptop GPU", vendor: "nvidia", integrated: false }] },
  { manufacturer: "HP", model: "HP Spectre x360 2-in-1 Laptop 14-eu0xxx", cpu: "Intel(R) Core(TM) Ultra 7 155H", gpus: [{ name: "Intel(R) Arc(TM) Graphics", vendor: "intel", integrated: true }] },
  { manufacturer: "Framework", model: "Laptop 16 (AMD Ryzen 7040 Series)", cpu: "AMD Ryzen 9 7940HS w/ Radeon 780M Graphics", gpus: [{ name: "AMD Radeon(TM) 780M", vendor: "amd", integrated: true }, { name: "AMD Radeon(TM) RX 7700S", vendor: "amd", integrated: false }] },
  { manufacturer: "Microsoft Corporation", model: "Surface Laptop 7th Edition", cpu: "Snapdragon(R) X Elite - X1E80100 - Qualcomm(R) Oryon(TM) CPU", gpus: [{ name: "Qualcomm(R) Adreno(TM) X1-85 GPU", vendor: "intel", integrated: true }] },
];
