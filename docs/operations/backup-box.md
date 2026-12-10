# O backup da caixa — toda noite, criptografado, e restaurado todo mês numa máquina limpa

> A caixa de produção da demo faz o próprio backup: `bin/backup-box.sh`, agendado por um timer do systemd,
> manda para um repositório **restic** (criptografado, incremental) no bucket de backup da plataforma. A
> retenção (7 diários · 4 semanais · 6 mensais) e a limpeza rodam **fora** da caixa, no GitHub Actions do
> produto. Uma vez por mês, `bin/backup-restore-proof.sh` restaura o último backup na bancada (BRIX) e pergunta
> à loja restaurada o que ela tem. O mecanismo genérico e a doutrina das identidades estão na página de backup
> do produto (`docs/operations/backup.md` do repositório Forge); esta página é a instalação **nesta** caixa.

## O que vai toda noite

| arquivo | o que é |
|---|---|
| `db.dump` | `pg_dump -Fc` do banco da caixa |
| `counts.tsv` | contagem **exata** de toda tabela, tirada logo após o dump — a prova mensal compara |
| `migrations.txt` | as migrações que o banco tinha aplicadas |
| `vol-media.tar` | o volume `media`, **se existir** (driver local). Com o driver s3 as fotos moram no bucket de mídia (R2), não aqui |
| `forge.lock` | o que a caixa rodava |
| `env.full`, `secrets.full` | o `.env` e o `.secrets` **inteiros** — a chave do cofre (`forge-vault-key`) entre eles |
| `SHA256SUMS`, `origin` | as somas, e de onde/quando |

Medido em 10/12 sobre o gold de produção mais recente desta máquina: **~28 MB por noite** (o dump; o volume
de mídia está vazio sob o driver s3).

⛔ **Não usa `bin/snapshot.sh take`.** O `take` aponta `gold/LATEST` para o que tirou, e o `bin/demo-reset.sh`
restaura o `LATEST`: um backup noturno do admin público, sujo, viraria o estado para onde o reset semanal
volta. O backup nunca escreve em `gold/` (o guard prova).

⚠️ **As fotos do R2 não entram.** Elas são o bucket de mídia, não a caixa; a prova mensal confere que as fotos
que o banco restaurado aponta **continuam lá** (passo 6). Copiar o R2 exigiria as chaves dele na caixa ou no
backup, que são do dono, não desta ferramenta.

## Instalar (uma vez, na caixa)

Pré-requisito: os gestos de nuvem do TL (conta gravadora, chave HMAC, repositório inicializado).

1. **O restic fixado** — o mesmo binário que o CI prova, por versão e sha256 (rodado do checkout do produto):

   ```bash
   ssh -i ~/.ssh/forge-demo-deploy root@<caixa> 'bash -s /usr/local/bin' < <checkout do Forge>/infra/backup/install-restic.sh
   ```

2. **Os três segredos** no `.secrets` da caixa (`/opt/forge-demo/.secrets`, `nome=valor`, uma linha cada —
   nunca no repositório, nunca num log; a senha também fica no gerenciador do dono):

   ```
   forge-backup-restic-password=<a senha do repositório restic>
   forge-backup-hmac-access-id=<o id da chave HMAC da conta gravadora>
   forge-backup-hmac-secret=<o segredo da chave HMAC>
   ```

3. **O destino** já vem no `.env` pelo deploy: `deploy/prod.env` declara `FORGE_BACKUP_REPOSITORY` e
   `FORGE_BACKUP_TAG`. Um `bash bin/deploy.sh prod` entrega também o `bin/backup-box.sh`.

4. **Conferir sem tocar em nada:** `bash bin/backup-box.sh --plan` na pasta da caixa.

5. **A primeira corrida, à mão**, e olhar o snapshot chegar:

   ```bash
   cd /opt/forge-demo && bash bin/backup-box.sh
   ```

6. **O timer:**

   ```bash
   cp deploy/systemd/forge-backup.service deploy/systemd/forge-backup.timer /etc/systemd/system/
   systemctl daemon-reload && systemctl enable --now forge-backup.timer
   systemctl list-timers forge-backup.timer        # a próxima corrida
   journalctl -u forge-backup -n 50                # a última
   ```

   (A pasta `deploy/systemd/` não é entregue pelo deploy: copie os dois arquivos do checkout, por `scp`.)

**Janela.** 01:30 de São Paulo, todo dia. O ciclo semanal renasce a caixa aos domingos a partir das 03:00 e a
trava dele mora na máquina do operador, invisível daqui — um dump no meio de um nascimento seria um banco
semeado pela metade. Se o ciclo mudar de horário, o timer muda junto.

**Saída.** `0` mandou · `1` um passo falhou (nomeado; nada é mandado pela metade, a pasta de preparo é
apagada) · `2` recusou antes de tocar em qualquer coisa (falta `.env`, destino, série, segredo ou restic).

## Provar a restauração — todo mês, na BRIX

```bash
export RESTIC_REPOSITORY=gs:<bucket>:/demo-prod     # ou o s3: da caixa, com a chave HMAC
export RESTIC_PASSWORD_FILE=~/.config/forge/backup-demo-password
bash bin/backup-restore-proof.sh
```

Os sete passos, cada um com o próprio nome quando falha:

1. **RECENT** — o último snapshot tem menos de 36 h (o timer da caixa roda)
2. **WHOLE** — todo arquivo bate com as somas que a caixa escreveu antes de mandar
3. **RESTORABLE** — o dump entra num postgres **vazio** da mesma imagem que a caixa roda, `--exit-on-error`
4. **THE SAME** — a contagem exata de toda tabela é igual à que a caixa tirou
5. **A SHOP** — produtos acima do piso (`--min-products`, 100) e referências de imagem > 0: um banco sem
   catálogo também "restaura com sucesso"
6. **PHOTOGRAPHS** — uma amostra aleatória das imagens (`--sample`, 12) é **baixada** na base pública de
   mídia da caixa: 200, `image/*`, bytes
7. **THE KEY** — os segredos vieram, a chave do cofre entre eles (pelo nome, nunca impressa)

O banco restaurado vive num contêiner descartável, sem porta publicada, e morre com a corrida.

**Medido em 10/12** (sobre o gold de produção de 20/10 e um repositório restic local): verde em 24 s — 193
tabelas iguais, 2 813 produtos, 52 702 referências de imagem, 12/12 fotos servidas. E vermelho no passo certo
para cada controle negativo: uma contagem a mais (4), base de mídia errada (6, 0/12), um arquivo adulterado
(2), um snapshot de 954 h (1), segredos sem a chave do cofre (7).

**O degrau seguinte** (ainda não automatizado): subir a pilha da bancada sobre o banco restaurado e rodar
`bin/prove-shop.mjs` contra ela — exige converter o backup num gold (`manifest.json` e o par), o que hoje só o
`bin/snapshot.sh take` sabe fazer.

## Recuperar a caixa de verdade (desastre)

1. `bash bin/backup-restore-proof.sh --snapshot <id>` numa máquina limpa — antes de mais nada, prove que o
   backup que você vai usar está inteiro.
2. Restaure os arquivos: `restic restore <id>:/opt/forge-demo/backup/staging --target ./recuperado`.
3. Numa caixa nova (`bin/provision-host.sh`, `bin/deploy.sh prod`), ponha de volta `.secrets` e as linhas do
   `.env` a partir de `secrets.full`/`env.full`, suba só o `postgres`, `pg_restore --no-owner` o `db.dump`,
   devolva o volume `media` se o `.tar` existir, rode `migrate` e suba a pilha — a mesma ordem do
   `bin/snapshot.sh restore` (cabeçalho dele).
