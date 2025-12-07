import React, { useState, useEffect } from 'react';
import { Layout, Card, Form, Radio, Checkbox, Button, Table, Tag, Badge, Statistic, Row, Col, message } from 'antd';
import { ReloadOutlined, ExportOutlined, CalculatorOutlined, SettingOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import axios from 'axios';
import { getFairPriceForEvent } from './services/oddsService';

const { Header, Content } = Layout;

// --- MOCK DATA (Matches your screenshot) ---
// In a real app, you would fetch this from Polymarket API and The Odds API
const MOCK_DATA = [
  { key: '1', market: 'Hurricanes vs. Sabres', category: 'sports', sub: 'NHL', type: 'Winner', polyPrice: 0.635, fairPrice: 0.632, liquidity: 50000, id: 'evt_1' },
  { key: '2', market: 'Wild vs. Jets', category: 'sports', sub: 'NHL', type: 'Winner', polyPrice: 0.445, fairPrice: 0.455, liquidity: 12000, id: 'evt_2' },
  { key: '3', market: 'Kraken vs. Islanders', category: 'sports', sub: 'NHL', type: 'Winner', polyPrice: 0.395, fairPrice: 0.400, liquidity: 3000, id: 'evt_3' },
  { key: '4', market: 'Avalanche vs. Blackhawks', category: 'sports', sub: 'NHL', type: 'Winner', polyPrice: 0.695, fairPrice: 0.681, liquidity: 80000, id: 'evt_4' },
  { key: '5', market: 'Bruins vs. Sharks', category: 'sports', sub: 'NHL', type: 'Winner', polyPrice: 0.555, fairPrice: 0.550, liquidity: 4500, id: 'evt_5' },
  { key: '6', market: 'Flames vs. Canucks', category: 'sports', sub: 'NHL', type: 'Winner', polyPrice: 0.425, fairPrice: 0.424, liquidity: 22000, id: 'evt_6' },
  { key: '7', market: 'Blue Jackets vs. Capitals', category: 'sports', sub: 'NHL', type: 'Winner', polyPrice: 0.415, fairPrice: null, liquidity: 1500, id: 'evt_7' },
  { key: '8', market: 'Flyers vs. Lightning', category: 'sports', sub: 'NHL', type: 'Winner', polyPrice: 0.355, fairPrice: null, liquidity: 900, id: 'evt_8' },
];

const App = () => {
  const [loading, setLoading] = useState(false);
  const [dataSource, setDataSource] = useState(MOCK_DATA);
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);

  useEffect(() => {
    // checks
    console.log('import.meta.env', import.meta.env);
    console.log('VITE_ODDS_API_KEY:', import.meta.env.VITE_ODDS_API_KEY);
  }, []);

  const fetchPolymarketData = async () => {
    setLoading(true);
    try {
      // Fetching active events with the tag 'Sports'
      // We use limit=50 to keep it fast. 
      // Use backend proxy to avoid CORS issues and centralize requests
      const response = await axios.get('https://flask-hello-world-nine-pi-50.vercel.app/api/polymarket/events', {
        params: {
          limit: 50,
          active: true,
          closed: false,
          tag_id: 745
        }
      });

      const rawData = response.data;

      // Map the API data to your Table format
      const formattedData = rawData
        .map((event) => {
          // Usually the first market in the event is the main one
          const market = event.markets.find(m => m.sportsMarketType === 'moneyline') || event.markets[0];
          if (!market) return null; // Skip events with no markets

          // Skip events that don't match the "Team A vs Team B" pattern

          if (!event.title || !/\s+vs\.?\s+|\s+at\s+|\s+@\s+|\s+or\s+/i.test(event.title)) {
            return null;
          }

          // The last one is not the spread but we need to identify the better way

          // Parsing the current price (Polymarket returns prices as strings in an array)
          // We assume index 0 is the 'Yes' or 'Home Team' price
          const currentPrice = market.outcomePrices ? JSON.parse(market.outcomePrices)[0] : 0;

          return {
            key: event.id,
            id: event.id,
            market: event.title, // The Title, e.g., "Chiefs vs. Ravens"
            slug: event.slug,    // The URL part, e.g., "chiefs-vs-ravens"
            category: 'Sports',
            sub: event.tags && event.tags[0] ? event.tags[0].label : 'General', // e.g. "NFL"
            polyPrice: currentPrice,
            // NOTE: Real liquidity requires the /markets endpoint, using volume as a proxy here
            liquidity: event.volume_24h || 0,
            fairPrice: Number(0.000001) // This still needs the Odds API to be calculated
          };
        })
        .filter(Boolean); // removes null/undefined/false

      setDataSource(formattedData);
      // If a sportsbook API key is set in Vite envs, attempt to enrich rows with fair prices.
      // We intentionally update the UI quickly with `formattedData`, and then
      // progressively update fairPrice as they are fetched.
      if (import.meta.env.VITE_ODDS_API_KEY) {
        message.info('Fetching fair odds from sportsbook (may be rate-limited)');
        (async () => {
          for (const row of formattedData) {
            try {
              const price = await getFairPriceForEvent(row);
              if (price != null) {
                setDataSource(prev => prev.map(p => p.key === row.key ? { ...p, fairPrice: price } : p));
              }
            } catch (e) {
              console.warn('Error fetching fair price for', row.market, e?.message || e);
            }
          }
        })();
      }
      message.success(`Successfully loaded ${formattedData.length} markets`);

    } catch (error) {
      console.error("Error fetching data:", error);
      message.error('Failed to fetch data from Polymarket');
    } finally {
      setLoading(false);
    }
  }

  // --- LOGIC: Calculate EV (Expected Value) ---
  const calculateEV = () => {
    setLoading(true);
    setTimeout(() => {
      message.success('Fair odds calculated for selected markets');
      setLoading(false);
    }, 1000);
  };

  const onSelectChange = (newSelectedRowKeys) => {
    setSelectedRowKeys(newSelectedRowKeys);
  };

  const rowSelection = {
    selectedRowKeys,
    onChange: onSelectChange,
  };

  // --- COLUMNS CONFIGURATION ---
  const columns = [
    {
      title: 'Market Name',
      dataIndex: 'market',
      key: 'market',
      render: (text) => <a href="#" style={{ fontWeight: 'bold', color: '#1890ff' }}>{text}</a>,
    },
    {
      title: 'Category',
      dataIndex: 'category',
      key: 'category',
    },
    {
      title: 'Sub-Category',
      dataIndex: 'sub',
      key: 'sub',
      render: (text) => <Tag color="blue">{text}</Tag>
    },
    {
      title: 'Bet Type',
      dataIndex: 'type',
      key: 'type',
      render: () => 'Moneyline'
    },
    {
      title: 'Poly Price (Yes)',
      dataIndex: 'polyPrice',
      key: 'polyPrice',
      render: (price) => <span style={{ fontWeight: 'bold' }}>{Number(price).toFixed(3)}</span>
    },
    {
      title: 'Early Price',
      key: 'early',
      render: () => <span style={{ color: '#ccc' }}>—</span>
    },
    {
      title: 'Fair Odds (Yes)',
      key: 'fair',
      render: (_, record) => {
        // If the row is missing or fairPrice is not set, show placeholder
        if (!record || record.fairPrice == null) return <span style={{ color: '#ccc' }}>—</span>;

        // Coerce values to numbers before calculating edge
        const fair = Number(record.fairPrice);
        const poly = Number(record.polyPrice);
        const edge = fair - poly;
        const isGoodVal = edge > 0;

        return (
          <span>
            {fair.toFixed(3)}
            <Tag color={isGoodVal ? 'success' : 'error'} style={{ marginLeft: 8 }}>
               {isGoodVal ? 'EV+' : 'EV-'}
            </Tag>
          </span>
        );
      }
    },
    {
      title: 'Difference (Fair - Poly)',
      key: 'difference',
      render: (_, record) => {
        // If the row is missing or fairPrice is not set, show placeholder
        if (!record || record.fairPrice == null) return <span style={{ color: '#ccc' }}>—</span>;

        // Calculate the difference (Fair Odds - Poly Price)
        const fair = Number(record.fairPrice);
        const poly = Number(record.polyPrice);
        const diff = fair - poly;
        const isPositive = diff > 0;

        return (
          <span style={{ fontWeight: 'bold', color: isPositive ? '#52c41a' : '#ff4d4f' }}>
            {isPositive ? '+' : ''}{diff.toFixed(4)}
          </span>
        );
      }
    },
    {
      title: '% Difference ((Fair - Poly) / Poly)',
      key: 'percentDifference',
      render: (_, record) => {
        // If the row is missing or fairPrice is not set, show placeholder
        if (!record || record.fairPrice == null) return <span style={{ color: '#ccc' }}>—</span>;

        // Calculate percentage difference: ((Fair - Poly) / Poly) * 100
        const fair = Number(record.fairPrice);
        const poly = Number(record.polyPrice);
        
        if (poly === 0) return <span style={{ color: '#ccc' }}>—</span>;
        
        const percentDiff = ((fair - poly) / poly) * 100;
        const isPositive = percentDiff > 0;

        return (
          <span style={{ fontWeight: 'bold', color: isPositive ? '#52c41a' : '#ff4d4f' }}>
            {isPositive ? '+' : ''}{percentDiff.toFixed(2)}%
          </span>
        );
      }
    }
  ];

  return (
    <Layout style={{ minHeight: '100vh', background: '#f0f2f5' }}>
      <Header style={{ background: '#fff', padding: '0 24px', borderBottom: '1px solid #e8e8e8', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ fontSize: '20px', fontWeight: 'bold' }}>Polymarket Local Analysis Tool</div>
        <div style={{ display: 'flex', gap: '15px' }}>
             <Tag icon={<SettingOutlined />} color="default">Odds API Quota: 19345</Tag>
             <Tag color="green">System Active</Tag>
        </div>
      </Header>

      <Content style={{ padding: '24px' }}>
        {/* STATUS BAR */}
        <Card style={{ marginBottom: 16, borderRadius: 8 }} bodyStyle={{ padding: '12px 24px' }}>
            <span style={{ color: '#faad14', marginRight: 8 }}>●</span> 
            Calculated fair odds for 6 markets, 22 failed / pending.
        </Card>

        {/* FILTERS SECTION */}
        <Card style={{ marginBottom: 16, borderRadius: 8 }}>
          <div style={{ color: '#888', marginBottom: 16 }}>
            Current Category: sports | Snapshot Time: {dayjs().format('YYYY-MM-DD HH:mm')}
          </div>

          <Form layout="horizontal" labelCol={{ span: 2 }} wrapperCol={{ span: 22 }} labelAlign="left">
            <Form.Item label="Time Range">
              <Radio.Group defaultValue="48h" buttonStyle="solid">
                <Radio.Button value="all">All</Radio.Button>
                <Radio.Button value="12h">12h</Radio.Button>
                <Radio.Button value="24h">24h</Radio.Button>
                <Radio.Button value="48h">48h</Radio.Button>
                <Radio.Button value="week">2-7 Days</Radio.Button>
              </Radio.Group>
            </Form.Item>

            <Form.Item label="Sport">
              <Checkbox.Group options={['NBA', 'NFL', 'NHL', 'MLB', 'SOCCER', 'UFC']} defaultValue={['NHL', 'NBA']} />
            </Form.Item>

            <Form.Item label="Price Filter">
              <Checkbox>Extreme Prices (0-10%, 90-100%)</Checkbox>
              <Checkbox>Deviation (11-30%, 70-89%)</Checkbox>
              <Checkbox>Neutral (31-69%)</Checkbox>
            </Form.Item>

            <Form.Item label="Liquidity">
               <Radio.Group defaultValue="medium">
                <Radio value="low">{'< 1000'}</Radio>
                <Radio value="medium">1000 - 20000</Radio>
                <Radio value="high">{'> 20000'}</Radio>
              </Radio.Group>
            </Form.Item>
            
            <Form.Item label="Bet Type">
                 <Radio.Group defaultValue="all" buttonStyle="solid">
                    <Radio.Button value="all">All</Radio.Button>
                    <Radio.Button value="winner">Winner</Radio.Button>
                    <Radio.Button value="spread">Spread</Radio.Button>
                    <Radio.Button value="total">Total</Radio.Button>
                 </Radio.Group>
            </Form.Item>
          </Form>

          {/* ACTION BUTTONS */}
          <div style={{ marginTop: 16, padding: '16px 0', borderTop: '1px solid #f0f0f0', display: 'flex', justifyContent: 'space-between' }}>
            <div>
                <Checkbox checked={true}>Select All ({dataSource.length})</Checkbox>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
                <Button>Calculate Early Price</Button>
                <Button type="primary" icon={<CalculatorOutlined />} onClick={calculateEV} loading={loading}>
                    Calculate Fair Odds (Selected: {selectedRowKeys.length})
                </Button>
                <Button icon={<ReloadOutlined />} onClick={fetchPolymarketData} loading={loading}>Refresh</Button>
                <Button icon={<ExportOutlined />}>CSV</Button>
            </div>
          </div>
        </Card>

        {/* DATA TABLE */}
        <Card bodyStyle={{ padding: 0 }} style={{ borderRadius: 8, overflow: 'hidden' }}>
           <Table 
              columns={columns} 
              dataSource={dataSource} 
              rowSelection={rowSelection}
              pagination={{ position: ['bottomRight'], pageSize: 50 }}
              size="middle"
           />
        </Card>
      </Content>
    </Layout>
  );
};

export default App;
