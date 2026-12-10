# Proxy-ReCAP 复刻

**任务**：RoboTwin put\_object\_cabinet\
**基础模型**：OpenPI π0.5\
**参考实现**：hzm8341/pi0.6（非官方、实验性 ReCAP Fork）\
**工程目录**：/home/nervai/robotics\_manipulation\_full

## 1. 整体思路

先用 550 条专家轨迹训练能完成 Cabinet 任务的 π0.5，再系统评估不同训练 Checkpoint 与执行长度 H。选定 100000/H40 后，在 RoboTwin 中自主执行并保存逐帧轨迹，沿用民间 Fork 的 Offline ReCAP 计算 Advantage 标签，再用这些数据进行带 Advantage 条件的策略微调，最后用新的场景进行对照评估。

```text
RoboTwin 专家数据（550 episodes）
            ↓ LeRobot 转换
π0.5 LoRA 训练（150k steps）
            ↓
15 Checkpoint × 6 Execution Horizon × 30 Seed（90 组）
            ↓
选择 100000 / H40 作为 ReCAP 数据采集起点
            ↓
RoboTwin 自主 Rollout（300 episodes，逐帧录制）
            ↓
Reward / Return + Progress Value Proxy
            ↓
50-step Advantage → Positive / Negative 标签
            ↓
LeRobot 数据 + Advantage Sidecar
            ↓
Advantage-conditioned ReCAP 微调（100k steps）
            ↓
Fresh-100（固定 H40）评估
```

## 2. 基础 π0.5：数据与训练

从 lerobot/robotwin\_unified 中提取 put\_object\_cabinet 的 **550 episodes、149,232 frames、30 FPS**。数据集元信息记录 **1,650 路 episode 视频**（每条轨迹三路相机），机器人 State 和 Action 均为 14 维。先用小数据集检验转换，再生成完整 LeRobot 数据并进行 **150,000 steps π0.5 LoRA** 训练。转换中断后，专门实现了在已有数据集上继续追加 Episode，而不是删除后全部重建。

| **主要文件** | **本次作用** |
| --- | --- |
| scripts/convert\_robotwin\_put\_object\_cabinet\_smoke\_to\_openpi.py | 少量轨迹转换与检查 |
| scripts/convert\_robotwin\_put\_object\_cabinet\_full\_to\_openpi.py | 完整 Cabinet 专家数据转换 |
| scripts/resume\_robotwin\_put\_object\_cabinet\_full\_to\_openpi.py | 恢复中断的转换任务 |
| openpi/src/openpi/training/config.py | 在 OpenPI 子模块中增加 Cabinet LoRA 配置 |
| configs/pi05\_robotwin\_put\_object\_cabinet.inference.yaml | 与已训练模型匹配的推理配置 |

**数据转换示例：**

```python
for episode in cabinet_episodes:
    for frame in episode:
        dataset.add_frame({
            "observation.images.front": frame.front_image,  # 示意：实际有三路相机
            "observation.state": frame.state,              # 14 维
            "action": frame.action,                         # 14 维
            "task": "put_object_cabinet",
        })
    dataset.save_episode()
```

## 3. 全 Checkpoint × Execution Horizon 筛选

优化 Execution Horizon（实际连续执行长度）。

实际完成 **15 个 Checkpoint × 6 个 H（6/10/20/30/40/50）× 30 个固定 Seed**，共 **90/90 组、2,700 次评估**。

| **Checkpoint** | **最佳 H** | **成功数 / 30** | **成功率** |
| --- | --- | --- | --- |
| 149999 | 50 | 23 | 76.7% |
| 140000 | 50 | 22 | 73.3% |
| 130000 | 50 | 23 | 76.7% |
| 120000 | 50 | 23 | 76.7% |
| **110000** | **40** | **25** | **83.3%** |
| 100000 | 40 | 21 | 70.0% |
| 90000 | 40 | 24 | 80.0% |
| 80000 | 40 | 23 | 76.7% |
| 70000 | 50 | 22 | 73.3% |
| 60000 | 50 | 22 | 73.3% |
| 50000 | 50 | 22 | 73.3% |
| 40000 | 40 | 20 | 66.7% |
| 30000 | 50 | 16 | 53.3% |
| 20000 | 40 | 16 | 53.3% |
| 10000 | 30 | 7 | 23.3% |

**最高的已验证组合是 110000/H40（25/30）。** 后续选取 100000/H40 用于 ReCAP 数据采集，将它作为有一定任务能力、同时还能采集到较多失败样本的实验起点。

关键文件与结果：

- scripts/experiments/sweep\_all\_cabinet\_checkpoints\_horizon\_30.sh：正式扫描脚本。

- simulation/RoboTwin/scripts/pi05\_openpi\_adapter.py：Action Chunk 的 H 步执行适配。

- simulation/RoboTwin/scripts/eval\_policy\_xpolicylab.py：固定种子闭环评估，使用原生 --protocol openpi。

- .local/results/horizon\_sweep/all\_checkpoints\_30seeds/summary.tsv：全部 90 组统计。

- .local/results/horizon\_sweep/all\_checkpoints\_30seeds/best\_h.tsv：每个 Checkpoint 的最佳 H。

## 4. Rollout 数据采集

为了获取 ReCAP 训练所需的数据，使用训练好的 π0.5 模型在 RoboTwin 仿真环境中自主执行任务，并逐帧记录整个执行过程。

模型每次预测 **50 步 Action Chunk**，实际执行前 **40 步（H=40）**，随后重新获取环境观测并进行下一次预测。采集时保存每个仿真时间步的 Observation、Action、机器人状态等信息，同时保留完整的 50 步预测动作，确保后续能够按照时间顺序计算 Reward、Return 和 Advantage。

每条 Rollout 主要保存以下数据：

| **数据** | **内容** |
| --- | --- |
| Observation | 三路相机图像及机器人当前观测 |
| State | 14 维机器人状态 |
| Action | 每个仿真时间步实际执行的 14 维动作 |
| Policy Chunk | 每次策略推理得到的完整 50 步预测动作 |
| Episode 信息 | Episode ID、时间步索引、策略决策与实际执行帧的对应关系 |
| 执行结果 | 任务成功或失败、总执行步数 |
| 视频 | 三路相机对应的执行过程视频 |

主要实现文件：

| **文件** | **作用** |
| --- | --- |
| simulation/RoboTwin/scripts/recap\_rollout\_recorder.py | 实现逐帧数据采集与轨迹保存 |
| simulation/RoboTwin/scripts/eval\_policy\_xpolicylab.py | 将 Recorder 接入 RoboTwin 的策略评估和动作执行流程 |
| scripts/experiments/collect\_recap\_frame\_100000\_h40\_300.sh | 批量执行并保存 300 条 Rollout |

最终使用 **Checkpoint 100000、H=40** 采集了 300 条完整 Rollout，其中 **183 条成功、117 条失败**，共包含 **130,152 帧、3,393 次策略决策**。

采集的数据主要保存为 trajectory.npz、policy\_chunks.npz、frames.jsonl 以及三路相机视频，用于后续生成逐帧 Reward、Return、Advantage 和正负训练标签。

## 5.  Advantage 公式推导与计算原理

### （1）Advantage 的基本概念

在强化学习中，Advantage（优势函数）用于衡量：**在当前状态下执行某个动作，相比当前策略的平均表现究竟好多少。**

其基本定义为：

![（1）Advantage 的基本概念，原文插图 01](media/proxy-recap/image1.png)

其中：

- $s_{t}$：第 $t$ 个时间步的机器人状态。

- $a_{t}$：当前执行的动作。

- $Q(s_{t},a_{t})$：在状态 $s_{t}$ 执行动作 $a_{t}$ 后，预期能够获得的累计回报，也就是未来还能获取到多少回报。

- $V(s_{t})$：在当前状态 $s_{t}$ 下，按照当前策略继续执行时的预期累计回报。

- $A(s_{t},a_{t})$：动作相对于当前策略平均水平的优势。

当 $A>0$ 时，表示该动作的结果优于预期；当 $A<0$ 时，表示该动作的结果低于预期。

例如，机器人正在抓取物体。如果当前策略的预期回报为 −0.5，而执行某个抓取动作后的预期回报为 −0.2，则：

![（1）Advantage 的基本概念，原文插图 02](media/proxy-recap/image2.png)

说明该动作具有正优势。这里的回报数值只是用于说明计算原理。

### （2）从 Advantage 定义推导 N-step Advantage

由于直接计算 $Q(s_{t},a_{t})$ 较为困难，可以利用机器人实际执行过程中获得的 Reward，以及未来状态的 Value 进行估计。

单步动作价值可以近似表示为：

![（2）从 Advantage 定义推导 N-step Advantage，原文插图 03](media/proxy-recap/image3.png)

代入 Advantage 定义：

![（2）从 Advantage 定义推导 N-step Advantage，原文插图 04](media/proxy-recap/image4.png)

其中，$r_{t}$ 为当前时间步的奖励，$\gamma$ 为折扣因子，折扣因子的作用是将过去的影响降低，这里折扣因子为1。

单步 Advantage 仅使用一步实际奖励，难以充分反映动作对后续任务的影响，因此可以扩展为 N-step Advantage：

![（2）从 Advantage 定义推导 N-step Advantage，原文插图 05](media/proxy-recap/image5.png)

该公式将 Advantage 分为三个部分：

- **未来 N 步的累计 Reward**：反映机器人实际执行过程中获得的奖励。

- **N 步后的 Value**：估计执行这些动作后，机器人所处状态的未来回报。

- **当前 Value**：作为比较基准，判断动作是否让未来回报优于预期。

本次Proxy-ReCAP 复刻采用 $\gamma =1$、$N=50$，因此公式简化为：

![（2）从 Advantage 定义推导 N-step Advantage，原文插图 06](media/proxy-recap/image6.png)

其中，$T$ 为当前 Episode 的总帧数。

**N=50 是 Advantage 的计算步长，是论文官方给出的超参数**

### （3）本次实验中的 Reward 与 Value

民间 Fork 根据任务最终是否成功生成 Reward。普通时间步使用固定惩罚，任务失败时在最后一个时间步施加额外惩罚。

归一化后的 Reward 为：

![（3）本次实验中的 Reward 与 Value，原文插图 07](media/proxy-recap/image7.png)

其中，$T_{max}$ 为最大 Episode 长度。本次计算示例取 $T_{max}=700$。

Value 使用民间 Fork 提供的 Progress-based Value Proxy，并非训练得到的 Value Model。

对于成功轨迹：

![（3）本次实验中的 Reward 与 Value，原文插图 08](media/proxy-recap/image8.png)

对于失败轨迹：

![（3）本次实验中的 Reward 与 Value，原文插图 09](media/proxy-recap/image9.png)

因此，成功轨迹的 Value 随任务进度逐渐接近零；而失败轨迹中所有时间步的 Value 均被设置为 −1。

### （4）Advantage 如何转换为训练标签

计算得到每个时间步的 Advantage 后，需要将连续的 Advantage 数值转换为离散的训练标签，以便模型学习不同优势条件下的动作分布。

首先，根据所有样本的 Advantage 分布，利用分位数确定分类阈值

随后，根据 Advantage 与阈值的大小关系生成二值标签：

![（4）Advantage 如何转换为训练标签，原文插图 10](media/proxy-recap/image10.png)

其中，$I_{t}=1$ 表示 Positive，$I_{t}=0$ 表示 Negative。

Positive 表示该动作的 Advantage 达到或超过设定阈值，Negative 则表示低于阈值。

采用分位数阈值，可以根据训练数据中 Advantage 的分布自适应划分样本，而不需要预先指定固定的 Advantage 数值边界。

完成标签生成后，将 `advantage_indicator` 作为额外条件输入策略模型，使其学习不同 Advantage 条件下的动作分布。在推理阶段，可以指定 Positive 条件，引导模型生成与较高 Advantage 样本相对应的动作。

## 6.  Offline ReCAP：从轨迹得到 Advantage 标签

这一阶段**主要使用民间 Fork 自带的 Reward、Value Proxy、N-step Advantage 和标签生成方法**；新增 RoboTwin Episode 导出、LeRobot 数据转换及 Advantage Sidecar 接入。

```text
逐帧 Rollout + Episode 成败结果
              ↓
每步 Reward + 完整轨迹 Return
              ↓
Progress-based Value Proxy
              ↓
50-step Reward + Value 差值 → Advantage
              ↓
全体 Frame 的分位数阈值 → Positive / Negative
              ↓
lerobot_fields.npz 与 LeRobot 帧序对齐
```

其中，标签生成直接使用民间 Fork 提供的脚本：

```bash
python scripts/label_recap_advantage.py \
    --input-episodes <episode_dir> \
    --output-dir <label_dir> \
    --positive-fraction 0.4 \
    --n-step-lookahead 50
```

脚本内部调用原有的 Reward、Value Proxy 和 Advantage 计算函数：

```python
rewards = compute_proxy_rewards(episode)
returns = compute_empirical_returns(rewards)
values = compute_progress_value_proxy(episode)
advantages = compute_n_step_advantages(rewards,values,n_step_lookahead=50)
```

完成计算后，使用全体 Frame 的 Advantage 分位数生成正负标签，并输出：

```text
recap_labels.jsonl
lerobot_fields.npz
```

随后将标签字段与 LeRobot 数据集对应的 Frame 关联，用于后续 ReCAP 条件训练。

本次生成 **124,302 Positive（95.51%）** 和 **5,850 Negative（4.49%）**

主要涉及的文件：

| **文件** | **作用** |
| --- | --- |
| export\_robotwin\_recap\_episodes.py | 将 RoboTwin Rollout 转换为 ReCAP Episode 格式 |
| scripts/create\_recap\_split\_manifest.py | 民间 Fork 原有的训练/验证集划分工具 |
| scripts/trim\_recap\_episodes.py | 民间 Fork 原有的静止尾帧处理工具 |
| scripts/label\_recap\_advantage.py | 直接调用的民间 ReCAP Advantage 标签生成入口 |
| src/openpi/training/recap\_offline.py | 民间 Fork 原有的离线 ReCAP 计算流程 |
| src/openpi/training/recap\_value\_proxy.py | 民间 Fork 原有的 Reward、Return、Value 和 Advantage 计算 |
| scripts/experiments/convert\_recap\_cabinet\_to\_lerobot.py | 将 Rollout 及标签转换、接入 LeRobot 数据集 |

## 7.  ReCAP 训练与推理

### 训练阶段

相比 π0.5，Proxy-ReCAP 主要增加了 **Advantage 标签作为额外输入条件**。

首先，根据 Rollout 计算每个 Frame 的 Advantage，并转换为 Positive 或 Negative 标签。训练时，标签从 `lerobot_fields.npz` 中读取，与对应的 Observation、Action 一起送入模型。

```python
# 读取训练样本
observation = {
    "images": camera_images,
    "state": robot_state,
    "prompt": "Put the object into the cabinet",
}

actions = rollout_actions

# 读取对应的 Advantage 标签
label = advantage_indicator  # True / False

# 转换为文本条件
condition = (
    "Advantage: positive"
    if label else "Advantage: negative"
)

# Tokenizer 编码
adv_tokens = tokenizer.tokenize(condition)

# 将 Advantage Token 加入模型输入
model_input = {
    **observation,
    "advantage_tokens": adv_tokens,
}
```

实际 Fork 会在 `embed_prefix()` 中将 Advantage Token 与图像、任务指令等 Token 一起输入 Transformer。

训练时分别计算无条件和有条件的 Flow Matching Loss：

```text
# 无条件训练：不使用 Advantage Token
loss_uncond = flow_matching_loss(
    observation, actions
)

# 有条件训练：使用 Advantage Token
loss_cond = flow_matching_loss(
    model_input, actions
)

# 合并损失
loss = loss_uncond + alpha * loss_cond
```

### 推理阶段

π0.5 推理时只需要图像、机器人状态和任务指令。

Proxy-ReCAP 则在原有输入基础上，**固定添加** `Advantage: positive` **条件**，引导模型生成较高 Advantage 对应的动作。

```python
# 当前机器人观测
observation = {
    "images": camera_images,
    "state": robot_state,
    "prompt": "Put the object into the cabinet",
}

# 固定使用 Positive 条件
adv_tokens = tokenizer.tokenize("Advantage: positive")

# 将条件加入模型输入
model_input = {
    **observation,
    "advantage_tokens": adv_tokens,
}

# Flow Matching 生成动作
actions = model.sample_actions(model_input)

# 预测 50 步，实际执行前 40 步
for action in actions[:40]:
    env.step(action)
```

## 8.  评估结果、归一化问题与结论

Fresh-100 评估使用**相同的 100 个固定 Seed、H=40**。已有汇总结果：

| **模型** | **成功数 / 100** | **成功率** |
| --- | --- | --- |
| π0.5 Baseline 100000 | 60 | **60%** |
| ReCAP 10000 | 21 | 21% |
| ReCAP 20000 | 30 | 30% |
| ReCAP 30000 | 40 | 40% |
| ReCAP 40000 | 40 | 40% |
| ReCAP 50000 | 34 | 34% |
| ReCAP 60000 | 40 | 40% |
| ReCAP 70000 | 39 | 39% |
| **ReCAP 80000** | **47** | **47%** |
| ReCAP 90000 | 33 | 33% |
| ReCAP 99999 | 32 | 32% |

同时还使用两次训练数据的norm\_state.json文件来测试，均无明显变化

可以看到，所有的checkpoint都不如最开始的baseline,可能的原因有这么一些：

- Advantage 几乎只是在区分轨迹终点，而不是动作好坏，117 条失败轨迹中，基本只有最后 50 帧被标记为 Negative,前面的轨迹的Advantage值大部分都是一样的，因为没有正式的Value model,所以这里处理的方式是，如果最终失败了，那么这一条轨迹的全部frame的value的值都是按照-1来计算，那么这一整条失败轨迹的全部内容除了最后50帧是一个比较低的值，其他的所有Advantage值都是一样的

- ReCAP 继续训练时，可能破坏了原来 π0.5 学到的策略，ReCAP的策略是学习无条件的模仿分支，加上带上Advantae条件的分支，即使某个动作被标记为 Negative，无条件分支仍然会学习这个动作**。**而我们的 Positive 标签又覆盖了大量失败动作，导致条件分支也难以将它们区分开。

![8.  评估结果、归一化问题与结论，原文插图 11](media/proxy-recap/image11.png)

### 成功轨迹

成功轨迹的 Value 随着任务接近完成而逐渐增大，其计算公式为：

![成功轨迹，原文插图 12](media/proxy-recap/image12.png)

假设成功轨迹共有 264 帧，在第 0 帧和第 50 帧：

![成功轨迹，原文插图 13](media/proxy-recap/image13.png)

因此，Value 增长量为：

![成功轨迹，原文插图 14](media/proxy-recap/image14.png)

而未来 50 步的累计 Reward 为：

![成功轨迹，原文插图 15](media/proxy-recap/image15.png)

代入 Advantage 公式：

![成功轨迹，原文插图 16](media/proxy-recap/image16.png)

由于每一步的 Value 增长量刚好抵消时间惩罚，因此整条成功轨迹的 Advantage 基本保持在 0。

### 失败轨迹

失败轨迹的 Value 始终为 −1，因此 Value 变化量为 0。

前 650 帧的 Reward 均为普通时间惩罚：

![失败轨迹，原文插图 17](media/proxy-recap/image17.png)

当执行到第 650 帧时，未来 50 步的计算范围首次包含终局失败惩罚：

![失败轨迹，原文插图 18](media/proxy-recap/image18.png)

因此曲线突然下降。

随后，由于剩余的普通时间步逐渐减少，累计惩罚减小，Advantage 又逐渐上升。

## 9. STEAM 方式下的 Advantage 曲线对比

下图展示了基于 STEAM 方式计算的 Advantage 随轨迹进度的变化。这里关注的是执行过程中不同动作片段的评价，而不只是整条轨迹最终成功还是失败。

![STEAM M0：成功与失败轨迹的 Advantage 随执行进度变化](media/proxy-recap/STEAM_M0_success_failure_advantage_illustrative.png)

- **成功轨迹（蓝线）**：Advantage 在整个执行过程中保持为正，表示这条轨迹中的动作整体具有较高的相对评价。
- **失败轨迹（橙线）**：Advantage 随执行进度逐步下降，并在中后段转为负值，对后续动作片段给出更低的评价，而不是只在终点附近标记失败。

相较于前述失败轨迹中大部分帧的 Advantage 几乎相同的情况，这种随执行过程变化、能够区分正负的信号，可以为**区分动作片段的好坏**提供依据：同一条失败轨迹中的动作不必得到几乎相同的评价，训练时也就有了更细的筛选信号。
