# pi0.5\_RoboTwin训练仿真评测流程

本文记录在 AutoDL 上完成 π0.5 LoRA 微调的环境配置、RoboTwin 数据转换、Smoke Test、正式训练、仿真环境搭建与固定 Seed 评测的完整流程和最后研究结果。

## 文档结构

- **OpenPI 环境配置与 Smoke Test**：先跑通最小训练闭环

- **正式训练**：完整 hammer 数据集、150k steps 与 checkpoint

- **RoboTwin 2.0 仿真环境搭建**：RTX 5090 / SAPIEN / RoboTwin

- **π0.5 × RoboTwin 仿真评测**：XPolicyLab、固定 300 Seeds、多 checkpoint 评测

- **结果整理**： 80k的checkpoints，h20的场景下效果最好

## 一、OpenPI 环境配置与 Smoke Test

这一部分用于先验证 **环境 → 数据转换 → 归一化 → π0.5 LoRA → checkpoint** 整条训练链路能够正常运行。

### 1. 创建工作区并下载 OpenPI

创建工作目录并 Clone OpenPI：

```bash
mkdir -p /root/autodl-tmp/pi05_robotwin
cd /root/autodl-tmp/pi05_robotwin
git clone --recurse-submodules https://github.com/Physical-Intelligence/openpi.git
cd openpi
```

### 2. 将缓存移动到数据盘

AutoDL 系统盘空间较小，因此将 uv、Hugging Face、OpenPI、LeRobot 等缓存放到数据盘。

创建目录：

```bash
mkdir -p \
  /root/autodl-tmp/pi05_robotwin/uv_cache \
  /root/autodl-tmp/pi05_robotwin/uv_python \
  /root/autodl-tmp/pi05_robotwin/openpi_cache \
  /root/autodl-tmp/pi05_robotwin/hf_cache \
  /root/autodl-tmp/pi05_robotwin/openpi_data \
  /root/autodl-tmp/pi05_robotwin/assets \
  /root/autodl-tmp/pi05_robotwin/checkpoints
```

将常用环境变量加入 ~/.bashrc：

```bash
cat >> ~/.bashrc <<'EOF'

# ===== RoboTwin / OpenPI =====
export HF_LEROBOT_HOME=/root/autodl-tmp/pi05_robotwin/openpi_data
export OPENPI_DATA_HOME=/root/autodl-tmp/pi05_robotwin/openpi_cache
export HF_HOME=/root/autodl-tmp/pi05_robotwin/hf_cache
export HF_ENDPOINT=https://hf-mirror.com
export UV_CACHE_DIR=/root/autodl-tmp/pi05_robotwin/uv_cache
export UV_PYTHON_INSTALL_DIR=/root/autodl-tmp/pi05_robotwin/uv_python
EOF

source ~/.bashrc
```

其中：

- HF\_LEROBOT\_HOME：LeRobot 数据集目录

- OPENPI\_DATA\_HOME：OpenPI 模型下载缓存

- HF\_HOME：Hugging Face 缓存

- HF\_ENDPOINT：Hugging Face 国内镜像

- UV\_CACHE\_DIR：uv 缓存

- UV\_PYTHON\_INSTALL\_DIR：uv Python 安装目录

### 3. 安装 uv

使用清华源安装：

```bash
python -m pip install -U uv -i https://pypi.tuna.tsinghua.edu.cn/simple
```

确认安装：

```bash
uv --version
```

### 4. 使用 uv 安装 Python 3.11

进入 OpenPI：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi
```

设置 uv 的缓存和 Python 安装位置：

```bash
export UV_CACHE_DIR=/root/autodl-tmp/pi05_robotwin/uv_cache
export UV_PYTHON_INSTALL_DIR=/root/autodl-tmp/pi05_robotwin/uv_python
export UV_PYTHON_INSTALL_MIRROR=https://mirror.nju.edu.cn/github-release/astral-sh/python-build-standalone
```

安装 Python 3.11：

```bash
uv python install 3.11
```

安装完成后，Python 位于：

```text
/root/autodl-tmp/pi05_robotwin/uv_python/
```

### 5. 安装 OpenPI

进入 OpenPI：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi
```

设置 uv：

```bash
export UV_CACHE_DIR=/root/autodl-tmp/pi05_robotwin/uv_cache
export UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple
export UV_HTTP_TIMEOUT=600
export UV_CONCURRENT_DOWNLOADS=16
```

安装 OpenPI 环境：

```bash
uv sync --python /root/autodl-tmp/pi05_robotwin/uv_python/cpython-3.11-linux-x86_64-gnu/bin/python3.11 --no-python-downloads
```

安装完成后可以检查：

```bash
uv run python --version
```

正常应为：

Python 3.11.x

### 6. 安装 FFmpeg

后续处理 LeRobot 视频数据需要 FFmpeg：

```text
apt-get update
apt-get install -y ffmpeg
```

检查：

ffmpeg -version

### 7. 将 RoboTwin 数据转换为 OpenPI 可用的 LeRobot 数据集

原始 RoboTwin 数据已经整理在：

```text
/root/autodl-tmp/pi05_robotwin/robotwin_unified
```

其主要结构为：

```text
robotwin_unified/
├── meta/
│   ├── info.json
│   └── episodes/
├── data/
│   ├── chunk-000/
│   │   ├── file-000.parquet
│   │   ├── file-001.parquet
│   │   └── ...
│   └── ...
└── videos/
    ├── observation.images.cam_high/
    ├── observation.images.cam_left_wrist/
    └── observation.images.cam_right_wrist/
```

这个数据集不能简单地复制几个文件出来使用，因为数值数据和视频数据是分开存储的。

每一个 episode 的：

```text
observation.state
action
timestamp
frame_index
```

位于共享的 Parquet 文件中，而三个相机的视频帧又位于共享的大 MP4 文件中。

meta/episodes/\*.parquet 中保存了每个 episode 对应的：

```text
data/chunk_index
data/file_index

videos/<camera>/chunk_index
videos/<camera>/file_index
videos/<camera>/from_timestamp
videos/<camera>/to_timestamp

tasks
length
```

所以转换的核心过程是：

```text
Episode metadata
        ↓
找到该 episode 的数值 Parquet
        ↓
读取 state / action / timestamp
        ↓
根据三个相机的 file_index 找到共享 MP4
        ↓
根据 from_timestamp + 帧内 timestamp
精确取出当前 episode 对应的视频帧
        ↓
重新组合成：
三路图像 + state + action + task
        ↓
使用 OpenPI 当前环境中的 LeRobotDataset
重新保存为兼容的数据集
```

#### 7.1 Smoke Test 使用的数据

为了先验证整个数据转换和 OpenPI 训练流程，不直接转换全部 hammer 数据，而只取前 5 个 beat\_block\_hammer episode：

```text
550
551
552
553
554
```

输出为：

local/robotwin\_hammer\_smoke

对应实际目录：

```text
/root/autodl-tmp/pi05_robotwin/openpi_data/local/robotwin_hammer_smoke
```

脚本文件名本身不影响转换逻辑，下面用 convert\_robotwin\_hammer\_smoke.py 表示这个冒烟转换脚本。

#### 7.2 Smoke 转换脚本

```python
from __future__ import annotations

import json
import shutil
from pathlib import Path

import av
import numpy as np
import pyarrow.dataset as pads
import pyarrow.parquet as pq

from lerobot.common.datasets.lerobot_dataset import LeRobotDataset
from lerobot.common.datasets.video_utils import decode_video_frames


# ============================================================
# 基本配置
# ============================================================

# 已经整理好的 RoboTwin unified 数据集。
SOURCE_ROOT = Path(
    "/root/autodl-tmp/pi05_robotwin/robotwin_unified"
)

# OpenPI / LeRobot 的本地数据目录。
HF_LEROBOT_HOME = Path(
    "/root/autodl-tmp/pi05_robotwin/openpi_data"
)

# 冒烟测试数据集的 repo_id。

OUTPUT_REPO_ID = "local/robotwin_hammer_smoke"


OUTPUT_ROOT = HF_LEROBOT_HOME / OUTPUT_REPO_ID


SOURCE_EPISODES = [550, 551, 552, 553, 554]


# π0.5 训练使用的三个 RoboTwin 相机。
CAMERAS = [
    "observation.images.cam_high",
    "observation.images.cam_left_wrist",
    "observation.images.cam_right_wrist",
]


# ============================================================
# 检查视频编码器
# ============================================================

def check_encoder() -> None:
    """
    检查 libsvtav1 是否存在。
    """

    try:
        av.codec.Codec("libsvtav1", "w")
    except Exception as exc:
        raise RuntimeError(
            "当前 PyAV 找不到 libsvtav1 编码器，"
            "无法使用 LeRobot 默认视频编码流程。"
        ) from exc

    print("libsvtav1 encoder: OK")


# ============================================================
# 读取整个源数据集的基础信息
# ============================================================

def load_source_info() -> dict:

    path = SOURCE_ROOT / "meta" / "info.json"

    with path.open("r", encoding="utf-8") as file:
        return json.load(file)


# ============================================================
# 读取指定 episode 的 metadata
# ============================================================

def load_episode_metadata() -> dict[int, dict]:
    """
    先读取：

        meta/episodes/.parquet

    找到每一个 episode 实际对应的：

        数值数据文件
        视频文件
        视频开始时间
        视频结束时间
        task
        episode 长度
    """

    meta_dir = SOURCE_ROOT / "meta" / "episodes"
    parquet_files = sorted(meta_dir.rglob(".parquet"))

    if not parquet_files:
        raise FileNotFoundError(
            f"No episode metadata under {meta_dir}"
        )

# 每个 episode 的基础字段。
    columns = [
        "episode_index",
        "data/chunk_index",
        "data/file_index",
        "dataset_from_index",
        "dataset_to_index",
        "tasks",
        "length",
    ]

# 再加入三个相机对应的视频定位信息。
    for camera in CAMERAS:
        columns.extend(
            [
                f"videos/{camera}/chunk_index",
                f"videos/{camera}/file_index",
                f"videos/{camera}/from_timestamp",
                f"videos/{camera}/to_timestamp",
            ]
        )

    dataset = pads.dataset(
        [str(path) for path in parquet_files],
format="parquet",
    )

    table = dataset.to_table(columns=columns)

# 只保留本次 Smoke Test 的 550～554。
    wanted = set(SOURCE_EPISODES)
    result = {}

    for row in table.to_pylist():
        episode_index = int(row["episode_index"])

        if episode_index in wanted:
            result[episode_index] = row

# 如果五个 episode 有任何一个没找到，
# 直接终止，而不是生成一个残缺数据集。
    missing = wanted - set(result)

    if missing:
        raise RuntimeError(
            f"Episode metadata missing: {sorted(missing)}"
        )

    return result


# ============================================================
# 读取一个 episode 的 state / action
# ============================================================

def load_episode_numeric_data(
episode_meta: dict,
source_episode: int,
) -> list[dict]:

    chunk_index = int(
        episode_meta["data/chunk_index"]
    )

    file_index = int(
        episode_meta["data/file_index"]
    )

    data_path = (
        SOURCE_ROOT
        / "data"
        / f"chunk-{chunk_index:03d}"
        / f"file-{file_index:03d}.parquet"
    )

    if not data_path.exists():
        raise FileNotFoundError(data_path)

# 这里利用 Parquet filter，
# 只读取当前 episode，而不是把整个大文件全部加载进内存。
    table = pq.read_table(
        data_path,
columns=[
            "observation.state",
            "action",
            "timestamp",
            "frame_index",
            "episode_index",
        ],
filters=[
            ("episode_index", "=", source_episode)
        ],
    )

    rows = table.to_pylist()

# 必须按照原始帧顺序排列。
    rows.sort(
key=lambda row: int(row["frame_index"])
    )

    expected_length = int(
        episode_meta["length"]
    )

# metadata 中记录了当前 episode 应该有多少帧。
# 如果读取出的行数不一致，说明数据定位有问题。
    if len(rows) != expected_length:
        raise RuntimeError(
            f"Episode {source_episode}: "
            f"metadata length={expected_length}, "
            f"parquet rows={len(rows)}"
        )

# frame_index 应该严格为：
#
# 0, 1, 2, 3, ...
#
# 如果中间缺帧，不能直接继续生成训练数据。
    for expected_frame, row in enumerate(rows):
        if int(row["frame_index"]) != expected_frame:
            raise RuntimeError(
                f"Episode {source_episode}: "
                f"frame discontinuity at "
                f"{expected_frame}: {row['frame_index']}"
            )

        if int(row["episode_index"]) != source_episode:
            raise RuntimeError(
                "episode_index mismatch"
            )

    return rows


# ============================================================
# 从共享 MP4 中解码当前 episode 的三个相机
# ============================================================

def decode_episode_videos(
episode_meta: dict,
rows: list[dict],
) -> dict[str, np.ndarray]:
    """

    多个 episode 会连续存放在同一个大 MP4 中。

    metadata 会告诉我们当前 episode 在这个 MP4 中的：

        from_timestamp
        to_timestamp

    而数值 Parquet 中的 timestamp 是 episode 内部时间。

    """

# 当前 episode 每一帧内部的时间。
    local_timestamps = [
        float(row["timestamp"])
        for row in rows
    ]

    decoded = {}

    for camera in CAMERAS:

# 找到这个相机对应的 MP4 chunk。
        chunk_index = int(
            episode_meta[
                f"videos/{camera}/chunk_index"
            ]
        )

        file_index = int(
            episode_meta[
                f"videos/{camera}/file_index"
            ]
        )

# 当前 episode 在共享 MP4 中的起止时间。
        start_timestamp = float(
            episode_meta[
                f"videos/{camera}/from_timestamp"
            ]
        )

        end_timestamp = float(
            episode_meta[
                f"videos/{camera}/to_timestamp"
            ]
        )

        video_path = (
            SOURCE_ROOT
            / "videos"
            / camera
            / f"chunk-{chunk_index:03d}"
            / f"file-{file_index:03d}.mp4"
        )

        if not video_path.exists():
            raise FileNotFoundError(video_path)

# 将 episode 内部时间转换成共享 MP4 中的绝对时间。
        query_timestamps = [
            start_timestamp + timestamp
            for timestamp in local_timestamps
        ]

# 最后一帧不能跑到当前 episode 的视频区间外。
        if query_timestamps[-1] >= end_timestamp + 1e-4:
            raise RuntimeError(
                f"{camera}: last query timestamp "
                f"{query_timestamps[-1]} >= "
                f"episode end {end_timestamp}"
            )

        print(
            f"    decoding {camera}\n"
            f"      video={video_path.name}\n"
            f"      range={start_timestamp:.4f}"
            f" -> {end_timestamp:.4f}\n"
            f"      frames={len(query_timestamps)}"
        )

# LeRobot 自己提供的视频解码函数。
#
# 返回：
#
# (N, C, H, W)
#
# 当前 RoboTwin 数据中应该为：
#
# (N, 3, 480, 640)
#
        frames = decode_video_frames(
            video_path,
            query_timestamps,
tolerance_s=1e-4,
backend="pyav",
        )

        if frames.shape[0] != len(rows):
            raise RuntimeError(
                f"{camera}: decoded "
                f"{frames.shape[0]} frames, "
                f"expected {len(rows)}"
            )

        if tuple(frames.shape[1:]) != (
            3,
            480,
            640,
        ):
            raise RuntimeError(
                f"{camera}: unexpected shape "
                f"{tuple(frames.shape)}"
            )

# 防止视频解码结果中出现异常数值。
        if not np.isfinite(
            frames.numpy()
        ).all():
            raise RuntimeError(
                f"{camera}: NaN/Inf detected"
            )

        decoded[camera] = frames.numpy()

    return decoded


# ============================================================
# 主转换流程
# ============================================================

def main() -> None:

# 先确认视频编码器存在。
    check_encoder()

# --------------------------------------------------------
# 检查源数据格式
# --------------------------------------------------------

    source_info = load_source_info()

    fps = int(source_info["fps"])

# 这个 RoboTwin 数据集实际是 30 FPS。
# 如果这里发生变化，后面的时间关系也需要重新检查。
    if fps != 30:
        raise RuntimeError(
            f"Expected 30 FPS, got {fps}"
        )

    print("Source dataset:")
    print("  version:", source_info["codebase_version"])
    print("  fps:", fps)

    state_feature = source_info[
        "features"
    ]["observation.state"]

    action_feature = source_info[
        "features"
    ]["action"]

# ALOHA 双臂：
#
# 左臂：6 joint + 1 gripper
# 右臂：6 joint + 1 gripper
#
# 一共 14 维。
    if state_feature["shape"] != [14]:
        raise RuntimeError(
            f"Unexpected state shape: "
            f"{state_feature['shape']}"
        )

    if action_feature["shape"] != [14]:
        raise RuntimeError(
            f"Unexpected action shape: "
            f"{action_feature['shape']}"
        )

# --------------------------------------------------------
# 创建 OpenPI 当前环境兼容的 LeRobot 数据集
# --------------------------------------------------------

# 如果之前运行过 Smoke Test，
# 删除旧输出，避免新旧数据混在一起。
    if OUTPUT_ROOT.exists():
        print(
            f"Removing previous smoke dataset:\n"
            f"  {OUTPUT_ROOT}"
        )
        shutil.rmtree(OUTPUT_ROOT)

# 明确定义新数据集保存哪些 feature。
    features = {
        "observation.images.cam_high": {
            "dtype": "video",
            "shape": (3, 480, 640),
            "names": [
                "channels",
                "height",
                "width",
            ],
        },

        "observation.images.cam_left_wrist": {
            "dtype": "video",
            "shape": (3, 480, 640),
            "names": [
                "channels",
                "height",
                "width",
            ],
        },

        "observation.images.cam_right_wrist": {
            "dtype": "video",
            "shape": (3, 480, 640),
            "names": [
                "channels",
                "height",
                "width",
            ],
        },

        "observation.state": {
            "dtype": "float32",
            "shape": (14,),
            "names": state_feature.get("names"),
        },

        "action": {
            "dtype": "float32",
            "shape": (14,),
            "names": action_feature.get("names"),
        },
    }

    dataset = LeRobotDataset.create(
repo_id=OUTPUT_REPO_ID,
root=OUTPUT_ROOT,

# RoboTwin 当前这批数据使用 ALOHA 双臂格式，
# 所以 robot_type 设置为 aloha。
robot_type="aloha",

fps=fps,
features=features,
use_videos=True,

image_writer_processes=0,
image_writer_threads=0,

video_backend="pyav",
    )

# 一次性取出 550～554 的 metadata。
    episode_metadata = load_episode_metadata()

# --------------------------------------------------------
# 转换 episode 550～554
# --------------------------------------------------------

    for output_episode, source_episode in enumerate(
        SOURCE_EPISODES
    ):
        print()
        print("=" \ 70)
        print(
            f"Source episode {source_episode}"
            f" -> output episode {output_episode}"
        )

        meta = episode_metadata[source_episode]

# 每个源 episode 都应该有一个自然语言任务描述。
        tasks = meta["tasks"]

        if not isinstance(tasks, list) or len(tasks) != 1:
            raise RuntimeError(
                f"Episode {source_episode}: "
                f"unexpected tasks={tasks}"
            )

        task = tasks[0]

        print("task:")
        print(" ", task)

# 读取这一条 episode 的：
#
# state
# action
# timestamp
# frame_index
        rows = load_episode_numeric_data(
            meta,
            source_episode,
        )

        print(
            "numeric frames:",
            len(rows),
        )

# 根据 timestamp 从三个共享 MP4 中
# 解出与这些数值帧一一对应的图片。
        camera_frames = decode_episode_videos(
            meta,
            rows,
        )

# ----------------------------------------------------
# 将每一帧重新写入新 LeRobot 数据集
# ----------------------------------------------------

        for frame_index, row in enumerate(rows):

            state = np.asarray(
                row["observation.state"],
dtype=np.float32,
            )

            action = np.asarray(
                row["action"],
dtype=np.float32,
            )

            if state.shape != (14,):
                raise RuntimeError(
                    f"state shape={state.shape}"
                )

            if action.shape != (14,):
                raise RuntimeError(
                    f"action shape={action.shape}"
                )

            if not np.isfinite(state).all():
                raise RuntimeError(
                    "state contains NaN/Inf"
                )

            if not np.isfinite(action).all():
                raise RuntimeError(
                    "action contains NaN/Inf"
                )

# 此时这一帧已经重新组合成：
#
# cam_high
# cam_left_wrist
# cam_right_wrist
# observation.state
# action
# task
#
# 这些字段正好对应后面 OpenPI TrainConfig
# 中 repack_transforms 使用的字段。
            dataset.add_frame(
                {
                    "observation.images.cam_high":
                        camera_frames[
                            "observation.images.cam_high"
                        ][frame_index],

                    "observation.images.cam_left_wrist":
                        camera_frames[
                            "observation.images.cam_left_wrist"
                        ][frame_index],

                    "observation.images.cam_right_wrist":
                        camera_frames[
                            "observation.images.cam_right_wrist"
                        ][frame_index],

                    "observation.state": state,

                    "action": action,

                    "task": task,
                }
            )

# 一个 episode 的所有 frame 添加完成后保存。
#
# 在当前 LeRobot 环境中，这一步会完成：
#
# 临时图像
#   ↓
# PyAV
#   ↓
# libsvtav1
#   ↓
# 三路 MP4
#
# 同时写入该 episode 的数值和 metadata。
        dataset.save_episode()

        print(
            f"Saved output episode "
            f"{output_episode}"
        )

    dataset.stop_image_writer()

# ========================================================
# 最终文件数量检查
# ========================================================

    print()
    print("=" \ 70)
    print("Conversion finished")
    print("Output root:")
    print(OUTPUT_ROOT)

    video_files = sorted(
        OUTPUT_ROOT.rglob(".mp4")
    )

    parquet_files = sorted(
        OUTPUT_ROOT.rglob(".parquet")
    )

    print(
        "MP4 files:",
        len(video_files),
    )

    print(
        "Parquet files:",
        len(parquet_files),
    )

# 5 个 episode × 3 个 camera = 15 个 MP4。
    expected_videos = (
        len(SOURCE_EPISODES)
        \ len(CAMERAS)
    )

    expected_parquets = len(SOURCE_EPISODES)

    if len(video_files) != expected_videos:
        raise RuntimeError(
            f"Expected {expected_videos} MP4 files, "
            f"got {len(video_files)}"
        )

    if len(parquet_files) != expected_parquets:
        raise RuntimeError(
            f"Expected {expected_parquets} parquet files, "
            f"got {len(parquet_files)}"
        )

# ========================================================
# 用 OpenPI 当前环境里的 LeRobot 再读一次
# ========================================================

    print()
    print("Reloading generated dataset...")

    verify_dataset = LeRobotDataset(
repo_id=OUTPUT_REPO_ID,
root=OUTPUT_ROOT,
episodes=list(
            range(len(SOURCE_EPISODES))
        ),
video_backend="pyav",
    )

    print(
        "Reload length:",
        len(verify_dataset),
    )

# 真正读取第一帧。

    first = verify_dataset[0]

    print()
    print("First sample:")

    for key, value in first.items():
        if hasattr(value, "shape"):
            print(
                f"  {key}: "
                f"shape={tuple(value.shape)}"
            )
        else:
            print(
                f"  {key}: {value}"
            )

    print()
    print("task:")
    print(first["task"])

# 三个相机必须都是：
#
# (C, H, W)
# =
# (3, 480, 640)
    for camera in CAMERAS:
        image = first[camera]

        if tuple(image.shape) != (
            3,
            480,
            640,
        ):
            raise RuntimeError(
                f"{camera} reload shape="
                f"{tuple(image.shape)}"
            )

    if tuple(first["observation.state"].shape) != (
        14,
    ):
        raise RuntimeError(
            "Reloaded state shape mismatch"
        )

    if tuple(first["action"].shape) != (
        14,
    ):
        raise RuntimeError(
            "Reloaded action shape mismatch"
        )

    print()
    print(
        "OPENPI HAMMER SMOKE DATASET "
        "CONVERSION PASSED"
    )


if __name__ == "__main__":
    main()
```

运行脚本时需要在 OpenPI 的 uv 环境中执行，因为脚本使用的 LeRobotDataset 必须和后面训练时使用的是同一套 LeRobot 版本。

例如脚本位于 OpenPI 目录时：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi
uv run convert_robotwin_hammer_smoke.py
```

转换成功后最终生成：

```text
/root/autodl-tmp/pi05_robotwin/openpi_data/
└── local/
    └── robotwin_hammer_smoke/
        ├── meta/
        ├── data/
        └── videos/
```

### 8. 准备 LeRobot 数据集

Smoke Test 使用的 LeRobot 数据集：

local/robotwin\_hammer\_smoke

由于：

```bash
export HF_LEROBOT_HOME=/root/autodl-tmp/pi05_robotwin/openpi_data
```

所以数据集对应目录为：

```text
/root/autodl-tmp/pi05_robotwin/openpi_data/local/robotwin_hammer_smoke
```

正常目录大致为：

```text
local/robotwin_hammer_smoke/
├── meta/
├── data/
└── videos/
```

### 9. 添加 π0.5 RoboTwin LoRA Smoke 配置

修改：

```text
/root/autodl-tmp/pi05_robotwin/openpi/src/openpi/training/config.py
```

可以先备份：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi
cp src/openpi/training/config.py src/openpi/training/config.py.bak
```

打开：

nano src/openpi/training/config.py

找到：

\_CONFIGS = \[

在 \_CONFIGS 列表内部加入：

```python
TrainConfig(
# 配置名称，后面的 compute_norm_stats 和 train.py 都使用这个名字。
name="pi05_robotwin_hammer_lora_smoke",

# π0.5 + LoRA。
model=pi0_config.Pi0Config(
pi05=True,
paligemma_variant="gemma_2b_lora",
action_expert_variant="gemma_300m_lora",
    ),

# RoboTwin 使用 ALOHA 风格的数据处理流程。
data=LeRobotAlohaDataConfig(
# 对应：
# /root/autodl-tmp/pi05_robotwin/openpi_data/local/robotwin_hammer_smoke
repo_id="local/robotwin_hammer_smoke",

# 使用每个 episode 中保存的 task 作为自然语言 Prompt。
base_config=DataConfig(
prompt_from_task=True,
        ),

# RoboTwin action 为绝对关节位置。
# OpenPI ALOHA pipeline 将左右机械臂关节转换成 delta action，
# gripper 仍然保持绝对值。
use_delta_joint_actions=True,

# 使用 OpenPI 官方 ALOHA 数据表示。
adapt_to_pi=True,

# 将 RoboTwin LeRobot 字段映射成 OpenPI 使用的字段。
repack_transforms=_transforms.Group(
inputs=[
                _transforms.RepackTransform(
                    {
                        "images": {
                            "cam_high": "observation.images.cam_high",
                            "cam_left_wrist": "observation.images.cam_left_wrist",
                            "cam_right_wrist": "observation.images.cam_right_wrist",
                        },
                        "state": "observation.state",
                        "actions": "action",
                        "prompt": "prompt",
                    }
                )
            ]
        ),
    ),

# 使用官方 π0.5 Base checkpoint 初始化。
weight_loader=weight_loaders.CheckpointWeightLoader(
        "gs://openpi-assets/checkpoints/pi05_base/params"
    ),

# 冻结原模型参数，只训练 LoRA 参数。
# 必须和上面的 model 配置保持一致。
freeze_filter=pi0_config.Pi0Config(
pi05=True,
paligemma_variant="gemma_2b_lora",
action_expert_variant="gemma_300m_lora",
    ).get_freeze_filter(),

# LoRA 微调不使用 EMA。
ema_decay=None,

# Smoke Test 参数。
batch_size=1,
num_workers=0,
num_train_steps=5,
log_interval=1,
save_interval=5,
keep_period=None,
wandb_enabled=False,

# 大文件全部保存到 AutoDL 数据盘。
assets_base_dir="/root/autodl-tmp/pi05_robotwin/assets",
checkpoint_base_dir="/root/autodl-tmp/pi05_robotwin/checkpoints",
),
```

这段配置必须放在：

```text
_CONFIGS = [
    ...
]
```

内部。

### 10. 计算 Normalization Statistics

设置运行环境：

```bash
export HF_LEROBOT_HOME=/root/autodl-tmp/pi05_robotwin/openpi_data
export OPENPI_DATA_HOME=/root/autodl-tmp/pi05_robotwin/openpi_cache
export HF_HOME=/root/autodl-tmp/pi05_robotwin/hf_cache
```

确保需要的目录存在：

```bash
mkdir -p \
  /root/autodl-tmp/pi05_robotwin/assets \
  /root/autodl-tmp/pi05_robotwin/checkpoints \
  /root/autodl-tmp/pi05_robotwin/openpi_cache
```

进入 OpenPI：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi
```

计算数据集的归一化参数：

```bash
uv run scripts/compute_norm_stats.py --config-name pi05_robotwin_hammer_lora_smoke
```

该命令主要统计：

```text
state
actions
```

成功时会看到类似：

```text
Computing stats: ...
Writing stats to: ...
```

归一化参数会保存到：

```text
/root/autodl-tmp/pi05_robotwin/assets/
└── pi05_robotwin_hammer_lora_smoke/
    └── local/
        └── robotwin_hammer_smoke/
```

### 11. 安装 Hugging Face CLI

直接从 Google Cloud Storage 下载 π0.5 Base 较慢，因此使用 Hugging Face 镜像提前下载预训练模型。

进入 OpenPI：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi
```

安装：

```bash
uv pip install -U huggingface_hub -i https://pypi.tuna.tsinghua.edu.cn/simple
```

### 12. 下载 π0.5 Base Checkpoint

创建 OpenPI checkpoint 缓存目录：

```bash
mkdir -p /root/autodl-tmp/pi05_robotwin/openpi_cache/openpi-assets/checkpoints
```

设置 Hugging Face 镜像：

```bash
export HF_ENDPOINT=https://hf-mirror.com
export HF_HOME=/root/autodl-tmp/pi05_robotwin/hf_cache
```

进入 OpenPI：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi
```

下载 π0.5 Base：

```bash
uv run hf download \
  robotgeneralist/openpi_checkpoint_mirrors2 \
  --revision 1fda6b04e83d625eb1a55d68db32050e248cac2b \
  --include "pi05_base/params/\" \
  --local-dir /root/autodl-tmp/pi05_robotwin/openpi_cache/openpi-assets/checkpoints
```

最终目录：

```text
/root/autodl-tmp/pi05_robotwin/openpi_cache/
└── openpi-assets/
    └── checkpoints/
        └── pi05_base/
            └── params/
```

而训练配置中使用的是：

```text
weight_loader=weight_loaders.CheckpointWeightLoader(
    "gs://openpi-assets/checkpoints/pi05_base/params"
)
```

由于已经设置：

```bash
export OPENPI_DATA_HOME=/root/autodl-tmp/pi05_robotwin/openpi_cache
```

OpenPI 会在本地缓存中找到已经下载好的 π0.5 Base 参数。

### 13. 开始 5-Step Smoke Test

设置环境变量：

```bash
export HF_LEROBOT_HOME=/root/autodl-tmp/pi05_robotwin/openpi_data
export OPENPI_DATA_HOME=/root/autodl-tmp/pi05_robotwin/openpi_cache
export HF_HOME=/root/autodl-tmp/pi05_robotwin/hf_cache
export HF_ENDPOINT=https://hf-mirror.com
export XLA_PYTHON_CLIENT_MEM_FRACTION=0.90
```

进入 OpenPI：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi
```

开始 Smoke Test：

```bash
uv run scripts/train.py pi05_robotwin_hammer_lora_smoke --exp-name=smoke_5step --overwrite
```

当前 Smoke Test 参数为：

```text
batch_size      = 1
num_workers     = 0
num_train_steps = 5
log_interval    = 1
save_interval   = 5
wandb           = false
```

目的只是确认完整训练流程能够正常执行。

正常情况下能够看到：

```text
Progress on: ...
loss=...
grad_norm=...
param_norm=...
```

训练结束后会保存最终 checkpoint。

### 14. 检查 Smoke Checkpoint

checkpoint 位于：

```text
/root/autodl-tmp/pi05_robotwin/checkpoints/
└── pi05_robotwin_hammer_lora_smoke/
    └── smoke_5step/
```

查看：

ls -lah /root/autodl-tmp/pi05\_robotwin/checkpoints/pi05\_robotwin\_hammer\_lora\_smoke/smoke\_5step

查看大小：

du -sh /root/autodl-tmp/pi05\_robotwin/checkpoints/pi05\_robotwin\_hammer\_lora\_smoke

如果最终 checkpoint 大约有 7～8 GB，同时训练正常结束并生成参数文件，就说明 Smoke Test 基本没有问题。

## 二、正式训练

### 1. 数据转换

先将筛选出的 beat\_block\_hammer 相关 RoboTwin episode 转换为当前 OpenPI 可以直接读取的数据格式。

转换完成后的数据集：

```text
/root/autodl-tmp/pi05_robotwin/openpi_data/local/robotwin_hammer_full
```

转换结果：

```text
Episodes:      550
Samples:       62896
MP4 files:     1650
Parquet files: 550
```

对应三路相机：

```text
observation.images.cam_high
observation.images.cam_left_wrist
observation.images.cam_right_wrist
```

以及：

```text
observation.state: 14维
action:            14维
task:              自然语言指令
```

### 2. 设置 OpenPI 环境变量

如果前面已经写入 ~/.bashrc，这里无需重复长期配置，只需确认当前 shell 已加载。

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi

export HF_LEROBOT_HOME=/root/autodl-tmp/pi05_robotwin/openpi_data
export OPENPI_DATA_HOME=/root/autodl-tmp/pi05_robotwin/openpi_cache
export HF_HOME=/root/autodl-tmp/pi05_robotwin/hf_cache
```

训练时额外设置 JAX 显存占用比例：

```bash
export XLA_PYTHON_CLIENT_MEM_FRACTION=0.90
```

### 3. 正式训练配置

正式训练使用配置：

pi05\_robotwin\_hammer\_lora

可以复制 Smoke Test 的配置，只需要调整正式训练相关参数即可。

主要参数：

```text
model=pi0_config.Pi0Config(
pi05=True,
action_horizon=50,
paligemma_variant="gemma_2b_lora",
action_expert_variant="gemma_300m_lora",
),

batch_size=8,
num_workers=4,

num_train_steps=150_000,

log_interval=100,
save_interval=10_000,
keep_period=10_000,
```

其中：

action\_horizon=50

表示每次 π0.5 预测未来 50 个 action。

数据集控制采样频率为 30 Hz，因此完整 action chunk 大约覆盖：

50 / 30 ≈ 1.67 s

训练使用单张 RTX 5090 32GB：

```text
batch_size = 8
num_workers = 4
```

实测训练速度大约：

≈ 1.2 s / step

### 4. 计算正式数据归一化参数

正式训练前必须基于完整的 robotwin\_hammer\_full 数据重新计算 normalization statistics。

执行：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi

uv run scripts/compute_norm_stats.py \
  --config-name pi05_robotwin_hammer_lora
```

计算内容主要包括：

```text
state:
    mean
    std
    q01
    q99

actions:
    mean
    std
    q01
    q99
```

计算完成后会写入：

```text
/root/autodl-tmp/pi05_robotwin/assets/
└── pi05_robotwin_hammer_lora/
    └── local/
        └── robotwin_hammer_full/
```

### 5. 开始正式训练

执行：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi

export HF_LEROBOT_HOME=/root/autodl-tmp/pi05_robotwin/openpi_data
export OPENPI_DATA_HOME=/root/autodl-tmp/pi05_robotwin/openpi_cache
export HF_HOME=/root/autodl-tmp/pi05_robotwin/hf_cache
export XLA_PYTHON_CLIENT_MEM_FRACTION=0.90

uv run scripts/train.py \
  pi05_robotwin_hammer_lora \
  --exp-name=hammer_full_v1 \
  --overwrite \
  2>&1 | tee \
  /root/autodl-tmp/pi05_robotwin/hammer_full_v1.log
```

其中：

pi05\_robotwin\_hammer\_lora

为训练配置名称。

hammer\_full\_v1

为本次实验名称。

训练日志保存到：

```text
/root/autodl-tmp/pi05_robotwin/hammer_full_v1.log
```

### 6. Checkpoint 保存

训练配置中：

```text
num_train_steps=150_000
save_interval=10_000
keep_period=10_000
```

因此训练过程中会保留约：

```text
10000
20000
30000
40000
...
140000
149999
```

最终 checkpoint 位于：

```text
/root/autodl-tmp/pi05_robotwin/checkpoints/
└── pi05_robotwin_hammer_lora/
    └── hammer_full_v1/
        ├── 10000/
        ├── 20000/
        ├── 30000/
        ├── ...
        └── 149999/
```

### 7. 训练日志

训练过程中每隔：

log\_interval=100

会记录一次训练指标，主要包括：

```text
loss
grad_norm
param_norm
```

日志形式类似：

```text
Step 100: loss=..., grad_norm=..., param_norm=...
Step 200: loss=..., grad_norm=..., param_norm=...
...
```

完整日志：

```text
/root/autodl-tmp/pi05_robotwin/hammer_full_v1.log
```

后续可以从该日志中提取数据并绘制：

```text
loss vs training step
grad_norm vs training step
```

## 三、RoboTwin 2.0 仿真环境搭建

记录 RoboTwin 2.0 在 RTX 5090 服务器上的基础仿真环境搭建流程。

### 1. 下载 RoboTwin

```bash
cd ~/autodl-tmp/pi05_robotwin

mkdir -p simulation
cd simulation

git clone --recurse-submodules https://github.com/RoboTwin-Platform/RoboTwin.git

cd RoboTwin
```

### 2. 创建 Conda 环境

创建 Python 3.10 环境：

```bash
conda create -n RoboTwin python=3.10 -y
```

如果说加载比较慢，就可以强制指定使用清华源

激活环境：

```bash
conda activate RoboTwin
```

确认 Python：

```bash
which python
python --version
```

实际使用：

Python 3.10.20

### 3. 安装 RTX 5090 对应的 PyTorch

RTX 5090 需要支持 sm\_120 的 PyTorch，因此使用：

```text
PyTorch 2.7.0
CUDA 12.8
```

安装：

```bash
python -m pip install \
  torch==2.7.0 \
  torchvision==0.22.0 \
  --index-url https://download.pytorch.org/whl/cu128 \
  --timeout 600
```

验证：

```bash
python - <<'PY'
import torch

print("Torch:", torch.__version__)
print("Torch CUDA:", torch.version.cuda)
print("CUDA available:", torch.cuda.is_available())
print("GPU:", torch.cuda.get_device_name(0))
print("Capability:", torch.cuda.get_device_capability(0))
print("Supported arch:", torch.cuda.get_arch_list())

x = torch.tensor([1.0, 2.0, 3.0], device="cuda")
print("CUDA test:", x \ 2)
PY
```

正常应看到类似：

```text
Torch: 2.7.0+cu128
Torch CUDA: 12.8
CUDA available: True
GPU: NVIDIA GeForce RTX 5090
Capability: (12, 0)
Supported arch: [..., 'sm_120', 'sm_120']
CUDA test: tensor([2., 4., 6.], device='cuda:0')
```

这里必须要有sm\_120或者computer\_120，其他版本的PyTorch可能会导致显卡识别不上

### 4. 安装 RoboTwin

进入 RoboTwin：

```bash
cd ~/autodl-tmp/pi05_robotwin/simulation/RoboTwin
conda activate RoboTwin
```

运行安装脚本：

```bash
bash scripts/_install.sh
```

对于 RTX 5090，需要注意不要让环境最终退回旧版本：

torch 2.4.1 + cu121

所以需要修改requirements.txt，把torch和torchvision这两个库注释掉，然后手动安装

安装结束后再次检查：

```bash
python -c "import torch; print(torch.__version__, torch.version.cuda)"
```

应保持：

2.7.0+cu128 12.8

### 5. 下载 RoboTwin Assets

执行：

```bash
bash scripts/_download_assets.sh
```

主要下载：

```text
background_texture.zip
objects.zip
embodiments.zip
```

这些都是环境资源包，挂着下载就行

### 6. 测试 SAPIEN 渲染

运行：

```bash
python scripts/test_render.py
```

如果输出：

Render Well

说明基本没什么问题，可以正常工作了

### 7. 测试完整 RoboTwin 仿真

创建一个只运行一次的测试配置：

```text
cp env_cfg/task_config/demo_clean.yml \
   env_cfg/task_config/smoke_test.yml
```

修改为只测试一个 episode：

```text
sed -i 's/^episode_num:.\/episode_num: 1/' \
    env_cfg/task_config/smoke_test.yml

sed -i 's/^collect_data:.\/collect_data: false/' \
    env_cfg/task_config/smoke_test.yml

sed -i 's/^eval_video_log:.\/eval_video_log: false/' \
    env_cfg/task_config/smoke_test.yml
```

使用 RoboTwin 自带任务测试：

```bash
bash collect_data.sh beat_block_hammer smoke_test 0
```

只要能够出现：

simulate data episode 0 success!

就说明完整任务链路已经跑通。

## 四、π0.5 × RoboTwin 仿真评测

### 1. 环境与目录

当前主要目录：

```text
/root/autodl-tmp/pi05_robotwin/
├── openpi/
├── simulation/RoboTwin/
├── checkpoints/
│   └── pi05_robotwin_hammer_lora/
│       └── hammer_full_v1/
└── fixed_eval/
```

主要环境：

```bash
RoboTwin 仿真环境：
conda activate RoboTwin

OpenPI 环境：
/root/autodl-tmp/pi05_robotwin/openpi/.venv
```

当前任务：

beat\_block\_hammer

OpenPI 训练配置：

pi05\_robotwin\_hammer\_lora

checkpoint 根目录：

```text
/root/autodl-tmp/pi05_robotwin/checkpoints/pi05_robotwin_hammer_lora/hammer_full_v1
```

### 2. 配置 XPolicyLab 的 π0.5 Adapter

配置文件：

```text
/root/autodl-tmp/pi05_robotwin/simulation/RoboTwin/XPolicyLab/policy/Pi_05/deploy.yml
```

当前关键配置：

```yaml
policy_name: Pi_05
protocol: ws
host: localhost
port: 6000

action_type: joint
obs_transform_pipeline: xspark-v1.0

policy_uv_env_path: /root/autodl-tmp/pi05_robotwin/openpi
train_config_name: pi05_robotwin_hammer_lora
repo_id: local/robotwin_hammer_full
```

ALOHA AgileX 的动作维度配置为：

```json
"aloha_agilex": {
  "arm_dim": [6, 6],
  "ee_dim": [1, 1]
}
```

即左右机械臂分别为 6 轴，并各有 1 个自由度的夹爪。

这个配置在:

```text
/root/autodl-tmp/pi05_robotwin/simulation/RoboTwin/env_cfg/robot/_robot_info.json
```

### 3. 安装 XPolicyLab WebSocket 依赖

XPolicyLab Policy Server 运行在 OpenPI 的 Python 环境中，因此需要在 OpenPI .venv 中安装 XPolicyLab 依赖：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi

UV_DEFAULT_INDEX=https://pypi.tuna.tsinghua.edu.cn/simple \
UV_HTTP_TIMEOUT=600 \
uv pip install -e /root/autodl-tmp/pi05_robotwin/simulation/RoboTwin/XPolicyLab
```

简单验证：

```bash
uv run python - <<'PY'
import msgpack
import msgpack_numpy
import websockets
import pydantic
print("XPolicyLab websocket dependencies OK")
PY
```

### 4. 验证 checkpoint 能正常加载

例如测试 checkpoint 100000：

```bash
cd /root/autodl-tmp/pi05_robotwin/openpi

uv run scripts/serve_policy.py \
  policy:checkpoint \
  --policy.config=pi05_robotwin_hammer_lora \
  --policy.dir=/root/autodl-tmp/pi05_robotwin/checkpoints/pi05_robotwin_hammer_lora/hammer_full_v1/100000
```

这里只是确认：模型文件和归一化参数没有什么问题

RoboTwin 正式评测时不使用这个 OpenPI 自带 server，而是使用 **XPolicyLab Policy Server**。

### 5. 先做 3 局闭环 Smoke Evaluation

正式大规模评测前，先确认整条链路：

```text
RoboTwin
   ↓ observation
XPolicyLab
   ↓
π0.5
   ↓ action chunk
RoboTwin
```

当前测试脚本：

```text
/root/autodl-tmp/pi05_robotwin/test_pi05_robotwin.sh
```

运行：

```bash
bash /root/autodl-tmp/pi05_robotwin/test_pi05_robotwin.sh
```

#### 5.1 test\_pi05\_robotwin.sh 的核心写法

测试脚本测试整个训练过程有没有问题，核心逻辑大概是：

```bash
#!/usr/bin/env bash

ROBOTWIN=/root/autodl-tmp/pi05_robotwin/simulation/RoboTwin
XPL=$ROBOTWIN/XPolicyLab
OPENPI=/root/autodl-tmp/pi05_robotwin/openpi

CKPT=/root/autodl-tmp/pi05_robotwin/checkpoints/pi05_robotwin_hammer_lora/hammer_full_v1/100000

# 1. 获取空闲端口
PORT=$(bash "$XPL/utils/get_free_port.sh")

# 2. 启动 π0.5 Policy Server
bash "$XPL/policy/Pi_05/setup_eval_policy_server.sh" \
    RoboTwin \
    beat_block_hammer \
    "$CKPT" \
    aloha_agilex \
    joint \
    0 \
    0 \
    "$OPENPI" \
    "$PORT" \
    localhost \
    > server.log 2>&1 &

SERVER_PID=$!

# 3. 等待模型加载完成、端口可连接
bash "$XPL/utils/wait_for_policy_server.sh" \
    localhost "$PORT" "$SERVER_PID" \
    "Pi05 smoke test" 1200

# 4. RoboTwin 通过 WebSocket 连接 π0.5，运行 3 个 episode
cd "$ROBOTWIN"
conda activate RoboTwin

bash scripts/eval_policy.sh \
    --bench_name RoboTwin \
    --task_name beat_block_hammer \
    --env_cfg_type aloha_agilex \
    --policy_name Pi_05 \
    --host localhost \
    --port "$PORT" \
    --protocol ws \
    --eval_batch false \
    --root_dir "$ROBOTWIN" \
    --device_id 0 \
    --additional_info "ckpt_name=$CKPT,action_type=joint" \
    --seed 0 \
    --task_config pi05_eval \
    --test_num 3 \
    --instruction_type seen \
    --expert_check true

# 5. 测试结束后关闭 Policy Server
kill "$SERVER_PID"
```

### 6. 使用固定的 300 个 Expert-valid Seed

当前 seed 文件：

```text
/root/autodl-tmp/pi05_robotwin/fixed_eval/valid_seeds_300.txt
```

这是提前运行 RoboTwin 仿真后筛选出的可得到正确专家轨迹、可用于评测的 Seed。可以先跑一遍专家评测，再从日志中提取成功的 Seed。

当前 evaluator 已增加 fixed-seed 模式。正式评测时传入：

fixed\_seed\_file=/root/autodl-tmp/pi05\_robotwin/fixed\_eval/valid\_seeds\_300.txt

并设置：

expert\_check=false

这样不会再对每个 checkpoint 重复执行专家轨迹。

### 7. eval\_policy\_xpolicylab.py 的 Fixed-seed 改动

为了让所有 checkpoint 都使用完全相同的一组 RoboTwin 场景，对：

```text
/root/autodl-tmp/pi05_robotwin/simulation/RoboTwin/scripts/eval_policy_xpolicylab.py
```

增加了 fixed-seed evaluation 逻辑。

正式评测脚本中通过：

```bash
--additional_info "ckpt_name=$CKPT,action_type=joint,fixed_seed_file=$SEEDS"
```

传入：

fixed\_seed\_file

eval\_policy\_xpolicylab.py 的核心改动是：读取固定 Seed 文件，并让每个 checkpoint 都按相同顺序评测这些 Seed；每个 Seed 对应生成的语言提示也保持固定。

### 8. 正式评测全部 checkpoint

正式脚本：

```text
/root/autodl-tmp/pi05_robotwin/eval_fixed_seeds_300.sh
```

使用 screen 长时间运行：

```bash
screen -S pi05_fixed_eval
```

开始评测：

```bash
bash /root/autodl-tmp/pi05_robotwin/eval_fixed_seeds_300.sh
```

#### 8.1 eval\_fixed\_seeds\_300.sh 的核心逻辑

正式脚本主要就是“遍历 checkpoint → 启动模型 → 跑固定 300 场景 → 保存结果”。

简化后的主逻辑：

```bash
#!/usr/bin/env bash

ROBOTWIN=/root/autodl-tmp/pi05_robotwin/simulation/RoboTwin
XPL=$ROBOTWIN/XPolicyLab
OPENPI=/root/autodl-tmp/pi05_robotwin/openpi

CKPT_ROOT=/root/autodl-tmp/pi05_robotwin/checkpoints/pi05_robotwin_hammer_lora/hammer_full_v1
SEEDS=/root/autodl-tmp/pi05_robotwin/fixed_eval/valid_seeds_300.txt
OUT_ROOT=/root/autodl-tmp/pi05_robotwin/eval_hammer_fixed300

conda activate RoboTwin

# 1. 找出所有 checkpoint，按 step 排序
mapfile -t CHECKPOINTS < <(
    find "$CKPT_ROOT" \
        -mindepth 1 -maxdepth 1 \
        -type d -printf '%p\n' \
    | awk -F/ '$NF ~ /^[0-9]+$/' \
    | sort -V
)

# 2. 逐 checkpoint 评测
for CKPT in "${CHECKPOINTS[@]}"; do

    STEP=$(basename "$CKPT")
    STEP_DIR="$OUT_ROOT/$STEP"
    mkdir -p "$STEP_DIR"

# 已完成则跳过，支持断点续跑
    if [[ -f "$STEP_DIR/DONE" ]]; then
        echo "[SKIP] $STEP"
        continue
    fi

    PORT=$(bash "$XPL/utils/get_free_port.sh")

# 3. 启动当前 checkpoint 的 π0.5 Policy Server
    bash "$XPL/policy/Pi_05/setup_eval_policy_server.sh" \
        RoboTwin \
        beat_block_hammer \
        "$CKPT" \
        aloha_agilex \
        joint \
        0 \
        0 \
        "$OPENPI" \
        "$PORT" \
        localhost \
        > "$STEP_DIR/server.log" 2>&1 &

    SERVER_PID=$!

    bash "$XPL/utils/wait_for_policy_server.sh" \
        localhost "$PORT" "$SERVER_PID" \
        "Pi05 checkpoint $STEP" 1200

# 4. 跑完全相同的 300 个固定场景
    cd "$ROBOTWIN"

    bash scripts/eval_policy.sh \
        --bench_name RoboTwin \
        --task_name beat_block_hammer \
        --env_cfg_type aloha_agilex \
        --policy_name Pi_05 \
        --host localhost \
        --port "$PORT" \
        --protocol ws \
        --eval_batch false \
        --root_dir "$ROBOTWIN" \
        --device_id 0 \
        --additional_info "ckpt_name=$CKPT,action_type=joint,fixed_seed_file=$SEEDS" \
        --seed 0 \
        --task_config pi05_eval \
        --test_num 300 \
        --instruction_type seen \
        --expert_check false \
        | tee "$STEP_DIR/eval.log"

# 5. 当前 checkpoint 完成后释放模型
    kill "$SERVER_PID"

# 正式脚本会在确认结果存在后再创建 DONE
    touch "$STEP_DIR/DONE"
done
```

### 9. 正式评测标准

当前统一评测配置：

```text
Task            : beat_block_hammer
Policy          : Pi_05
Action type     : joint
Robot           : aloha_agilex

Instruction     : seen
Test num        : 300 / checkpoint
Fixed seeds     : 300
Expert check    : false
Eval batch      : false
Video logging   : false
```

每个 checkpoint 都面对 **完全相同的 300 个场景**，因此可以直接比较训练过程中不同 checkpoint 的成功率。

失败 episode 如果一直执行到：

Fail! 400 / 400

表示模型在最大 400 step 内没有满足任务成功条件。

### 10. 结果目录

正式结果目录：

```text
/root/autodl-tmp/pi05_robotwin/eval_hammer_fixed300/
```

结构大致为：

```text
eval_hammer_fixed300/
├── 10000/
│   ├── server.log
│   ├── eval.log
│   ├── result.txt
│   ├── status.txt
│   └── DONE
├── 20000/
├── 30000/
├── ...
└── summary.csv
```

最终汇总：

```text
/root/autodl-tmp/pi05_robotwin/eval_hammer_fixed300/summary.csv
```

格式：

```text
checkpoint,success,total,success_rate,status
10000,xxx,300,xx.xx,done
20000,xxx,300,xx.xx,done
30000,xxx,300,xx.xx,done
...
```

## 五、结果整理

### 训练 Loss

![训练 Loss，原文插图 01](media/pi05-robotwin/image1.png)

### 固定 300 Seeds 和 H50 评测成功率（action\_horizon=50）

![固定 300 Seeds 和 H50 评测成功率（action\_horizon=50），原文插图 02](media/pi05-robotwin/image2.png)

可以看出，80k的效果是相对比较好的，所以之后的测试模型都选用80k的checkpoints

### 不同 action\_horizon 评测成功率（Horizon Sweep）

![不同 action\_horizon 评测成功率（Horizon Sweep），原文插图 03](media/pi05-robotwin/image3.png)

| Execution Horizon | 成功数 | 总数 | 成功率 |
| --- | --- | --- | --- |
| H=50 | 16 | 30 | 53.33% |
| H=20 | 29 | 30 | **96.67%** |
| H=10 | 23 | 30 | 76.67% |
| H=5 | 9 | 30 | 30.00% |

从图表可以看出，当action\_hroizon等于20的情况，效果有了非常显著的提升，这个参数的意思就是，每一次推理，取前面的20步作为实际的运动，后面的30步都抛弃，也就是每隔20步推理一次

最终在80k的checkpoints，clean场景下，h20的情况下，测试了300次，得到的最终稳定的成功率在**88%**。

同样的80k的checkpoints，在h20，randomized的场景下，测试了300次，得到的最终稳定的成功率在**74%**，证明模型具备一定的泛化能力。
