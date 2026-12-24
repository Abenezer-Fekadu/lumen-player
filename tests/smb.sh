#!/bin/bash
# A Samba server with test files, for SmbTest.kt and for trying the app: bash tests/smb.sh <empty folder> [port] [extra global option]…
# Then: LUMEN_SMB=127.0.0.1:4450:abebe:Selam-123 LUMEN_SMB_FILES=<folder> ./gradlew :lumen-player-react-native:testDebugUnitTest
set -e
home=$(realpath "$1"); port=${2:-4450}; shift 2 || shift 1
mkdir -p "$home"/{films/"Old ones",open,run}
[ -f "$home/films/big.mp4" ] || head -c 60000000 /dev/urandom > "$home/films/big.mp4"
echo song > "$home/films/ትዝታ.mp3"; echo film > "$home/open/free.mp4"; echo x > "$home/films/.hidden"
for i in $(seq 500); do echo "$i" > "$home/films/Old ones/An old film with quite a long name $i.mp4"; done
id abebe > /dev/null 2>&1 || useradd -M -s /usr/sbin/nologin abebe
chmod a+rx "$home"; chmod -R a+rX "$home/films" "$home/open"
{
  printf '[global]\nsmb ports = %s\nserver string = Test\nnetbios name = STUDY\nmap to guest = Bad User\nserver min protocol = SMB2_02\nload printers = no\nlog level = 1\n' "$port"
  for d in "private dir" "lock directory" "state directory" "cache directory" "pid directory" "ncalrpc dir"; do echo "$d = $home/run"; done
  echo "log file = $home/run/log"; for o in "$@"; do echo "$o"; done
  printf '[Films]\npath = %s/films\nvalid users = abebe\n[Open]\npath = %s/open\nguest ok = yes\n[Secret$]\npath = %s/open\n' "$home" "$home" "$home"
} > "$home/smb.conf"
printf 'Selam-123\nSelam-123\n' | smbpasswd -c "$home/smb.conf" -s -a abebe > /dev/null
exec smbd -s "$home/smb.conf" -F --no-process-group
