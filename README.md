# dq9-AT-V3

独立実装の実験版。ROMや録画、教師画像はブラウザ内のみで処理し、リポジトリには含めない。旧 dq9-AT のマップ同定コードは使用していない。GP2/ROM形式は提供された node-dq9-tools_v2/gp2.js と dq9-at-engine/rom.py の形式記述を参照。

## 実行
GitHub Pages またはローカルの index.html を Chrome で開く。WebGPU が必要。
1. 日本版 YDQJ ROM、録画を読み込む。
2. 上下画面の矩形を指定し、地図照合する。既定の登録仮説は 256×224 OBG の中央 256×192 を表示するフィールド画面で検証したもの。
3. マーカー候補を表示する。校正済みの worldTransform（x,z のアフィン係数と既知 y）または既知主人公 XYZ、モデル最大半径を入力する。カメラ JSON が空欄なら地図ごとのROM初期通常カメラ定数を使用（実際の追従・特殊カメラの校正とは別）。
4. 透過教師 PNG を含む JSON を読み込む。各要素の id, species, image (data:image URL), anchorX, anchorY, referenceScale (px/world) が必須。教師の視点・姿勢はデータに明記する。画像はここで生成しない。
5. ROI 計算・照合。結果は仮説として出力。正確な POP イベントではない。

初期カメラの命令位置のみ旧リポジトリの rom-initial-camera.mjs / rom-overlay.mjs を参照し、ARM9・overlay17をローカルROMから展開して定数を読む。マップ同定コードは流用していない。

## 数学仕様

Q=N-P、水平回転を yaw δ とし、距離 D、俯角 β、注視高さ H を校正する。h=Qy-H とすると、
- R(δ)=Qx cosδ-Qz sinδ
- Z(δ)=D-sinβ h-cosβ(Qz cosδ+Qx sinδ)
- U(δ)=cosβ h-sinβ(Qz cosδ+Qx sinδ)
- u=cx+fx R/Z, v=cy-fy U/Z, s=fy/Z

全ての分子・分母は a+b cosδ+c sinδ。近遠面と左右上下の画角制約、モデルの支持球を使って連続区間を分割。u,v および s×最大モデル半径がピクセルセル境界を横切る角度を解析的に解く。角度刻み探索はしない。各区間の極値を解析的に求め、ROI と倍率範囲を保存する。代表点での教師照合にはセル幅に応じた近似誤差がある。テンプレート参照倍率は s/referenceScale。教師の不透明画素から最大64点を抽出しGPUに常駐。照合は射影セルのアンカーと倍率のみを使用。スケール総当たりはしない。

観測位置クラスタごとに候補区間を保持。共通 δ の最大支持区間を sweep line (O(K log K)) で求める。全観測が整合する場合のみ候補を除外。競合時は生の仮説を保持する。地図・位置仮説間の δ は混ぜない。未検出は空き・遮蔽なしの証拠にしない。移動 edge のサンプリングは任意の近似で、実際の経路や高さを保証しない。

## ローカル検証（2026-12-09）
Chrome MCP、指定された日本版ROM。
- 7,507 NitroFS files、1,010 map records、151 static graph、3,934 nodes、6,044 edges、graph decode failures 0。
- ROM初期通常カメラ4種を実ROMから抽出。ウォルロ地方は selector 0、距離14、俯角約32.88°、半画角15°、注視高0.75。これは実カメラ追従状態の検証ではない。
- 282 OBG reference images、reference decode errors 0。
- 実録画 1230秒（ウォルロ地方表示）: F01M0001、map ID candidates 20001/20043、MSE 0.001220375、上画面マーカー (182.68,63.05)、地図画像上 (182.68,79.05)。
- tests.html: 6,468 visible analytic interval checks, 1,105 cells; stage heights differ in projected scale; common delta intersection and contradictory/endpoint cases pass.
- WebGPU synthetic RGBA teacher at scale=20 matches correct node only (score=1); wrong anchor and wrong scale rejected. 3 pairs only; not a full game workload benchmark.

## 未成立の範囲
- 実DQ9の各カメラモード/追従/ブレンドの校正、上画面マーカーから world XYZ の自動変換（とくにY）、ROMモデル全方向・全姿勢の教師画像生成は未完成。入力契約を分離し、仮定値で認識成功と判定しない。
- マップ表示中の一部静的フィールド画像とマーカーの実測のみ。未対応MAP/MBK、複雑なUI、複数の同形マーカー、マップ名OCRなどは未検証。
- 実映像のモンスターID・node対応の正答率、5ms、AT特定は未実証。部分遮蔽は色スコアでのみ許容し、正確な遮蔽判定ではない。
- サブピクセル・ネイティブ固定小数点・モデルの透視歪み・モデル中心のクリッピング等の誤差を別途評価する必要がある。ROIセルの代表点が全ての連続位置で同じ画像スコアになることは保証しない。
- 連続照合は現在フレームの仮説を表示するのみ。初見をPOPとみなさず spawnEvents は空。録画シークやマップ遷移時は再同定が必要。

テストページ: tests.html。ROMデータは持ち出さない。
