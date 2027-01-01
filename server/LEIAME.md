# Servidor do acesso remoto

Duas partes, numa máquina com IP público:
- **encontro** (`server.js`, Node, sem pacotes): dá o ID a cada computador e leva os recados que ligam um ao outro. Não vê tela, mouse nem teclado. Guarda só IDs e chaves públicas.
- **turn** ([coturn](https://github.com/coturn/coturn)): quando a rede não deixa os dois se ligarem direto, repassa os dados, que já chegam cifrados e que ele não consegue abrir.

## Instalar (Ubuntu com Docker, nginx e certbot)
1. Copie `server.js`, `compose.yml` e `env.exemplo` para `/opt/2m-acesso`. Nessa pasta, crie o `.env` a partir do `env.exemplo` e rode `chmod 600 .env` e `install -d -o 10890 -g 10890 -m 700 dados`.
2. `cd /opt/2m-acesso && docker compose up -d`, e confira: `curl http://127.0.0.1:8090/v1/health` responde `{"ok":true}`.
3. Copie `nginx.exemplo` para `/etc/nginx/sites-available/2m-acesso` com o seu endereço, crie o link em `sites-enabled`, e rode `nginx -t`, `systemctl reload nginx` e `certbot --nginx -d acesso.SEU-DOMINIO`.
4. Abra o TURN no firewall (e no painel do provedor, se houver um lá):
   `ufw allow 3478/tcp`, `ufw allow 3478/udp` e `ufw allow 49160:49259/udp`.

O **código de ativação** que se cola no 2M Listen é `https://acesso.SEU-DOMINIO/#` seguido do `ACTIVATION_CODE`, o mesmo em todos os computadores. Para vê-lo inteiro: `. /opt/2m-acesso/.env; echo "https://acesso.SEU-DOMINIO/#$ACTIVATION_CODE"`. Quem o tem pode usar o servidor, mas não entra em nenhum computador: para isso ainda é preciso o aceite ou a senha de lá.

## Cuidar
- **Trocar o código**: mude o `ACTIVATION_CODE` no `.env` e rode `docker compose up -d`. Todos precisam colar o novo; os IDs continuam os mesmos.
- **Consumo**: a conexão direta não passa por aqui. A repassada gasta a banda da máquina: o vídeo usa até 8 Mbit/s, que entram e saem.
- **Registros**: `docker compose logs -f`. O nginx anota os endereços IP, como nos outros sites.
- **Remover**: `docker compose down`, a pasta `/opt/2m-acesso`, o site do nginx e as regras do firewall.
- **Cópia de segurança**: a pasta `dados`. Sem ela, cada computador recebe um ID novo.
