//! Single-position Candle inference for fpramunno/lol-item-recommender's
//! TransformerRecommender (model.py, Apache-2.0). Player rows are the sequence.

use candle_core::{DType, Result, Tensor, D};
use candle_nn::{layer_norm, linear, ops, Linear, Module, VarBuilder};
use std::collections::HashMap;

const PLAYERS: usize = 10;
const WIDTH: usize = 256;
const HEADS: usize = 8;
const HEAD_SIZE: usize = WIDTH / HEADS;
const EPS: f64 = 1e-5;

fn attention(x: &Tensor, vb: VarBuilder<'_>) -> Result<Tensor> {
    // PyTorch packs Q, K, V into one linear map in that order.
    let packed = Linear::new(
        vb.get((3 * WIDTH, WIDTH), "in_proj_weight")?,
        Some(vb.get(3 * WIDTH, "in_proj_bias")?),
    )
    .forward(x)?;
    let heads = |index: usize| {
        packed
            .narrow(1, index * WIDTH, WIDTH)?
            .reshape((PLAYERS, HEADS, HEAD_SIZE))?
            .transpose(0, 1)?
            .contiguous()
    };
    let scores = heads(0)?.matmul(&heads(1)?.t()?)?;
    let scaled = (scores / (HEAD_SIZE as f64).sqrt())?;
    let context = ops::softmax(&scaled, D::Minus1)?
        .matmul(&heads(2)?)?
        .transpose(0, 1)?
        .contiguous()?
        .reshape((PLAYERS, WIDTH))?;
    linear(WIDTH, WIDTH, vb.pp("out_proj"))?.forward(&context)
}

fn block(x: &Tensor, condition: &Tensor, vb: VarBuilder<'_>) -> Result<Tensor> {
    let normalized = layer_norm(WIDTH, EPS, vb.pp("norm1"))?.forward(x)?;
    let x = (x + attention(&normalized, vb.pp("attn"))?)?;

    // FiLM applies the same (1 + scale, shift) to all ten tokens.
    let film = linear(WIDTH, 2 * WIDTH, vb.pp("film.linear"))?.forward(condition)?;
    let scale = (film.narrow(1, 0, WIDTH)? + 1.0)?;
    let shift = film.narrow(1, WIDTH, WIDTH)?;
    let x = x.broadcast_mul(&scale)?.broadcast_add(&shift)?;

    let normalized = layer_norm(WIDTH, EPS, vb.pp("norm2"))?.forward(&x)?;
    let hidden = linear(WIDTH, 512, vb.pp("ffn.0"))?
        .forward(&normalized)?
        .gelu_erf()?;
    x + linear(512, WIDTH, vb.pp("ffn.3"))?.forward(&hidden)?
}

/// Returns unnormalized logits in the training vocabulary's item order.
pub(super) fn predict(
    weights: &HashMap<String, Tensor>,
    players: &[f32],
    condition: &[f32],
    buyer: usize,
) -> Result<Vec<f32>> {
    if buyer >= PLAYERS || players.len() != PLAYERS * 448 || condition.len() != 38 {
        candle_core::bail!("invalid Teacher input dimensions or buyer")
    }
    let Some(projection) = weights.get("projection.weight") else {
        candle_core::bail!("missing Teacher projection")
    };
    let device = projection.device();
    // Tensor clones share their storage. VarBuilder checks each parameter's shape.
    let vb = VarBuilder::from_tensors(weights.clone(), DType::F32, device);
    let players = Tensor::from_slice(players, (PLAYERS, 448), device)?;
    let condition = Tensor::from_slice(condition, (1, 38), device)?;
    let hidden = linear(38, WIDTH, vb.pp("condition_mlp.0"))?
        .forward(&condition)?
        .gelu_erf()?;
    let condition = linear(WIDTH, WIDTH, vb.pp("condition_mlp.2"))?.forward(&hidden)?;
    let mut tokens = linear(448, WIDTH, vb.pp("projection"))?.forward(&players)?;
    for i in 0..4 {
        tokens = block(&tokens, &condition, vb.pp(format!("blocks.{i}")))?;
    }
    let buyer = tokens.narrow(0, buyer, 1)?.contiguous()?;
    let output = layer_norm(WIDTH, EPS, vb.pp("norm_out"))?.forward(&buyer)?;
    linear(WIDTH, 208, vb.pp("head"))?
        .forward(&output)?
        .squeeze(0)?
        .to_vec1()
}
