import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const MP_TOKEN = Deno.env.get('MP_ACCESS_TOKEN')
    if (!MP_TOKEN) {
      return new Response(JSON.stringify({ error: 'MP_ACCESS_TOKEN não configurado' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const body = await req.json()
    const { produto, cliente, pagamento, closer } = body

    // Monta os itens
    const items = [{
      id: produto.id,
      title: produto.nome,
      description: produto.descricao || produto.nome,
      quantity: 1,
      unit_price: pagamento.valor,
      currency_id: 'BRL',
    }]

    // Monta o pagador
    const payer: any = {
      name: cliente.nome?.split(' ')[0] || '',
      surname: cliente.nome?.split(' ').slice(1).join(' ') || '',
      email: cliente.email,
    }
    if (cliente.tel) {
      const tel = cliente.tel.replace(/\D/g, '')
      payer.phone = { area_code: tel.slice(0, 2), number: tel.slice(2) }
    }
    if (cliente.doc) {
      const doc = cliente.doc.replace(/\D/g, '')
      payer.identification = {
        type: doc.length === 11 ? 'CPF' : 'CNPJ',
        number: doc,
      }
    }

    // Monta payment_methods
    const payment_methods: any = {}
    if (pagamento.forma === 'pix') {
      payment_methods.excluded_payment_types = [{ id: 'credit_card' }, { id: 'debit_card' }, { id: 'ticket' }]
      payment_methods.installments = 1
    } else {
      payment_methods.excluded_payment_types = [{ id: 'ticket' }]
      payment_methods.installments = pagamento.parcelas || 1
      payment_methods.default_installments = pagamento.parcelas || 1
    }

    // Monta a preferência
    const preferencia: any = {
      items,
      payer,
      payment_methods,
      expires: true,
      expiration_date_to: new Date(Date.now() + 30 * 60 * 1000).toISOString(), // 30 min
      external_reference: `DP-${produto.id}-${Date.now()}`,
      statement_descriptor: 'DIGITAL PRESSURE',
      metadata: {
        produto_id: produto.id,
        closer: closer || '',
        desconto: pagamento.desconto || 0,
      },
      back_urls: {
        success: 'https://app.digitalpressure.com.br',
        failure: 'https://app.digitalpressure.com.br',
        pending: 'https://app.digitalpressure.com.br',
      },
      auto_return: 'approved',
    }

    const res = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${MP_TOKEN}`,
      },
      body: JSON.stringify(preferencia),
    })

    const data = await res.json()

    if (data.error || !data.init_point) {
      console.error('MP error:', data)
      return new Response(JSON.stringify({ error: data.message || data.error || 'Erro ao criar preferência no Mercado Pago' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({
      link: data.init_point,
      id: data.id,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (err) {
    console.error('Erro geral:', err)
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
