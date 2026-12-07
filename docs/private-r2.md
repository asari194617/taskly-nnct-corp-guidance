# 配布資料の非公開R2ストレージ

配布PDFと地図画像は、UI用バケットとは別の非公開R2バケットへ格納します。企業情報・学生別割り当て・抽出JSON・DBダンプはアップロードしません。配信対象は私有 `guidance.json` の `documents` に登録された文書だけです。

## バケットと権限

- バケット名: `taskly-nnct-corp-guidance-2026-documents`
- ストレージクラス: Standard。r2.dev公開アクセスは無効、カスタムドメインなし。
- オブジェクトキー: `documents[].file_name` と同じ、ディレクトリを含まないファイル名。
- API実行用の資格情報: このバケットだけに限定した Object Read only。UI配備用のキーは変更・流用しない。
- 更新作業: 対象バケットへ書ける管理者の資格情報を使う。API実行用キーへ書き込み権限を追加しない。

[Cloudflareの認証ガイド](https://developers.cloudflare.com/r2/api/tokens/)に従い、バケットを指定してキーを作成します。OAuthによるR2管理権限と、S3互換APIのAccess Key ID / Secret Access Keyは別です。APIトークン管理権限のないOAuth認証から、S3キーを新規作成することはできません。

## サーバーの設定

本番サービス専用の `.env.production` に次の名前を設定します。値をGit・Actionsログ・公開コメントへ含めません。

```dotenv
DOCUMENT_STORAGE=r2
R2_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
R2_BUCKET=taskly-nnct-corp-guidance-2026-documents
R2_ACCESS_KEY_ID=<bucket-scoped-read-only-access-key-id>
R2_SECRET_ACCESS_KEY=<bucket-scoped-read-only-secret>
```

既存のComposeは `env_file` からこれらを読み込みます。データベース・認証・暗号化鍵など、他の設定を置き換えないでください。資格情報はビルドへ渡さず、APIコンテナの実行時だけに渡します。

## 資料のアップロードと検証

元PDFの抽出と検証は、引き続きGit外の非公開ディレクトリで行います。各文書をアップロードするときは、次のメタデータを設定します。

| 項目                | 設定                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------- |
| Content-Type        | 文書の `mime_type`。PDFは `application/pdf`、地図は `image/svg+xml` または `image/png`  |
| Content-Disposition | SVGは `attachment; filename="<file_name>"`、それ以外は `inline; filename="<file_name>"` |
| Cache-Control       | `no-store`                                                                              |

[R2のオブジェクトAPI](https://developers.cloudflare.com/api/resources/r2/subresources/buckets/subresources/objects/)またはS3互換APIを利用できます。Cloudflare CLIは `cf r2 objects` で管理できます。CLIに必要なHTTPメタデータの指定がない場合は、REST APIのアップロードリクエストへ上記ヘッダーを付けます。

アップロード後は、管理者権限で全オブジェクトを読み戻し、元ファイルとのSHA-256一致・MIME・Content-Disposition・no-storeを確認します。抽出JSONや学生データがバケットに含まれていないことも確認します。

既存の地図PDFがベクターで作成されている場合は、管理用の環境でSVGを作成できます。PyMuPDFをインストールし、私有データのディレクトリを出力先に指定してください。

```sh
python -m pip install 'PyMuPDF==2.2'
python scripts/export_map_svg.py /path/to/guidebook.pdf /private/path/arena-map.svg --page 12 --rotate 90
```

SVGは文字をパスに変換し、埋め込み画像や外部参照を含む出力を拒否します。元の地図画像と向き・全体の縦横比・ブース座標の一致を確認します。SVGを新しいキーへアップロードし、地図の `id` とブース座標を維持したまま、文書一覧と許可リストのキー・MIMEを一緒に更新します。SVGを配信できるAPIを先に配備し、旧画像は切り戻しに備えて保持します。SVGはブラウザーで画像要素として読み込み、拡大後の表示サイズで描画します。

見やすい配色で描画する場合は、参照元と向きが同じ私有JSONを `--artwork` に渡します。`reference: [width, height]` は参照画像の寸法です。座標は左上を原点にします。

- `areas: [{role, points}]` は通路・施設・立ち入り不可の面です。roleは `walkway`、`facility`、`restricted`、`access-area`、`service-area`、`rest-area`。pointsは多角形の頂点です。
- `outlined_text: {source_sha256, path_indices}` を指定すると、文字として抽出できるグリフと、レビュー済みの文字アウトラインをSVGから取り除きます。ハッシュは回転後のPDFページから生成された元のSVG全体を対象にし、添字は文書の順序に並ぶ `path` 要素の0始まりの位置です。
- `booth_blocks` は元のブース描画を覆う矩形です。`label_covers: [{bounds, role}]` は元のラベルの背景を整える矩形です。矩形は [x, y, 幅, 高さ] の順で、roleには面と同じ指定に加え、図面の地色を使う `land` を指定できます。

地図の文書メタデータに `map_labels: [{x, y, text?, icon?, align?, emphasis?, target_floor?}]` を登録すると、アプリが文字と目印を重ね、既存の `booths` 座標でブース枠と番号を描画します。x・yは図面左上を原点に正規化した0〜1の座標です。iconは `door`、`stairs`、`toilet`、`desk`、`bag`、`meal`、alignは目印に対する文字の位置（`right`、`left`、`below`）、emphasisは立ち入り禁止などに使う `warning` です。`stairs` の target_floor には移動先の文書IDを指定します。

ブース番号と目印の位置を原本と照合し、ライト・ダークの両方で表示を確認します。凡例は `map_legend` 配列に `booth`、`reception`、`access`、`rest`、`restricted` から登録します。ラベル、区画座標、生成したSVGは非公開で管理します。

## CORS

ブラウザーから署名付きURLを使うため、対象画面のoriginだけへ読み取りを許可します。CORSでバケットを公開状態に変更することはありません。

```json
{
  "rules": [
    {
      "allowed": {
        "origins": ["https://nnct-corp-guidance-2026.taskly.iy0306.com"],
        "methods": ["GET", "HEAD"],
        "headers": ["Range", "Content-Type"]
      },
      "exposeHeaders": [
        "ETag",
        "Content-Length",
        "Content-Range",
        "Accept-Ranges",
        "Content-Disposition"
      ],
      "maxAgeSeconds": 600
    }
  ]
}
```

[CloudflareのCORSガイド](https://developers.cloudflare.com/r2/buckets/cors/)に従い、応答の検証では実際のUI originを `Origin` ヘッダーに指定します。

## 署名付きURLの境界

認証済みAPIが最長5分かつ元セッションの残り期限以内のpresigned GET URLを発行し、ブラウザーはR2から直接読み込みます。資料本体をアプリケーションサーバーへ中継しません。

発行済みURLを持つ利用者は、そのURLの期限まで資料を取得できます。ログアウトで新規発行を止めても、既に発行したR2 URLを個別に即時失効することはできません。URLは一時的な閲覧権限として扱い、ログ・分析イベント・共有コメントへ残さないでください。期限切れ後は認証済みAPIから再発行します。詳細は[Cloudflareのpresigned URLガイド](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)を参照してください。

R2移行前のローカル文書は、新APIとR2からの読み取りを確認するまで保持します。移行後にアクティブなデータディレクトリから外す場合も、取り込み手順と切り戻し方法を確認してから行います。

APIを先に更新する移行では、旧UIのCSPでもR2画像を表示できるよう、事前にHTMLの `img-src` へそのアカウントの正確なR2 S3 originだけを追加します。稼働中HTMLの原本を非公開領域へ保存し、追加するorigin以外のHTMLバイト列・スクリプトのSHAハッシュ・Content-Type・no-cacheを保持します。準備後に別の配備でHTMLが変わっていた場合は上書きせず、準備をやり直します。これは移行時だけの互換対応です。以後のUI配備では通常のCSP生成処理が同じoriginを含みます。

最初のR2対応APIは、切り戻しに備えて従来のホスト側Composeで配備します。R2対応版の正常稼働と画面からの直接取得を確認した後、レビュー済みの新しい `compose.production.yaml` をホストへ同期し、同じ配備SHAでAPIを再作成して資料ディレクトリのマウントを外します。以後のAPI実行時にローカルPDF・PNGは不要です。R2への転送・読み戻し検証が済んだ文書だけを、許可リストに従ってホストのアクティブなデータディレクトリから削除します。JSONの取り込み元やDBは削除しません。

R2対応前のAPIへ切り戻す場合は、旧Composeのマウントを復元し、同じ私有バケットから文書を非公開ディレクトリへダウンロードしてから起動します。取り込み・更新は管理者のGit外の作業場所で元資料と抽出結果を検証して行い、API実行コンテナへ文書を置く運用へ戻さないでください。
